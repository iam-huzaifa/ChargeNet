-- ============================================================
-- ChargeNet booking tests for the live Supabase database
-- ============================================================
-- What this script does:
--   Runs the 9 booking test cases against the real Supabase
--   tables and prints a PASS or FAIL notice for each test.
--
-- Before running:
--   1. Create two test users in Supabase Authentication > Users
--      (or use two existing app users).
--   2. Paste their UUIDs below where marked PASTE HERE.
--   3. Make sure at least one charging station has two ports
--      with status 'available'.
--
-- How it works:
--   The SQL Editor normally runs without a logged-in user, so
--   auth.uid() is empty. This script sets the JWT claims inside
--   each test transaction so create_booking() sees a real
--   customer, the same way the application API does.
--
-- Cleanup:
--   Every booking created by the tests is cancelled at the end
--   of the script. The rows stay in the bookings table with
--   status 'cancelled' as history. Nothing is deleted.
-- ============================================================

-- Test settings ------------------------------------------------
-- EDIT THESE TWO UUIDs, then run the whole script.
create temp table chargenet_test_cfg (
  customer_a uuid,
  customer_b uuid,
  port_1 int,
  port_2 int,
  base_time timestamptz
);

insert into chargenet_test_cfg (customer_a, customer_b, port_1, port_2, base_time)
select
  '00000000-0000-0000-0000-000000000000'::uuid,  -- PASTE HERE: Customer A UUID
  '00000000-0000-0000-0000-000000000000'::uuid,  -- PASTE HERE: Customer B UUID
  (select id from charging_ports where status = 'available' order by id limit 1),
  (select id from charging_ports where status = 'available' order by id offset 1 limit 1),
  date_trunc('day', now() at time zone 'Asia/Karachi') + interval '30 days 10 hours';

create temp table chargenet_test_ids (
  test_no int,
  booking_id bigint
);

-- The tests switch to the authenticated/anon roles, so those
-- roles need access to the two temporary tables.
grant select, insert, update on chargenet_test_cfg, chargenet_test_ids
  to authenticated, anon;

-- Stop early with a clear message if the setup is incomplete.
do $$
declare
  cfg chargenet_test_cfg%rowtype;
begin
  select * into cfg from chargenet_test_cfg;
  if cfg.customer_a = '00000000-0000-0000-0000-000000000000'::uuid
     or cfg.customer_b = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Please paste two real test customer UUIDs at the top of this script first.';
  end if;
  if cfg.port_1 is null or cfg.port_2 is null then
    raise exception 'Two available ports are needed. Check charging_ports has at least two rows with status available.';
  end if;
  raise notice 'Setup OK. Port 1 = %, Port 2 = %, test day starts %', cfg.port_1, cfg.port_2, cfg.base_time;
end $$;

-- TEST 1: Customer A books port 1, 10:00-11:00 ----------------
begin;
do $$
declare
  cfg chargenet_test_cfg%rowtype;
  v_id bigint;
begin
  select * into cfg from chargenet_test_cfg;
  perform set_config('request.jwt.claims',
    json_build_object('sub', cfg.customer_a::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_id := create_booking(cfg.port_1, cfg.base_time, cfg.base_time + interval '1 hour');
  insert into chargenet_test_ids values (1, v_id);
  raise notice 'TEST 1 PASS: booking created, id %', v_id;
exception when others then
  raise notice 'TEST 1 FAIL: %', sqlerrm;
end $$;
commit;

-- TEST 2: Same port, overlapping time 10:30-11:30 -------------
begin;
do $$
declare
  cfg chargenet_test_cfg%rowtype;
  v_id bigint;
begin
  select * into cfg from chargenet_test_cfg;
  perform set_config('request.jwt.claims',
    json_build_object('sub', cfg.customer_a::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_id := create_booking(cfg.port_1, cfg.base_time + interval '30 minutes',
                         cfg.base_time + interval '90 minutes');
  insert into chargenet_test_ids values (2, v_id);
  raise notice 'TEST 2 FAIL: overlapping booking was accepted, id %', v_id;
exception when others then
  if sqlerrm ilike '%no_overlapping_active_bookings%' or sqlerrm ilike '%exclusion%' then
    raise notice 'TEST 2 PASS: overlap rejected by exclusion constraint: %', sqlerrm;
  else
    raise notice 'TEST 2 PASS (rejected, different message): %', sqlerrm;
  end if;
end $$;
commit;

-- TEST 3: Different port, same time ---------------------------
begin;
do $$
declare
  cfg chargenet_test_cfg%rowtype;
  v_id bigint;
begin
  select * into cfg from chargenet_test_cfg;
  perform set_config('request.jwt.claims',
    json_build_object('sub', cfg.customer_a::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_id := create_booking(cfg.port_2, cfg.base_time, cfg.base_time + interval '1 hour');
  insert into chargenet_test_ids values (3, v_id);
  raise notice 'TEST 3 PASS: different port booked at the same time, id %', v_id;
exception when others then
  raise notice 'TEST 3 FAIL: %', sqlerrm;
end $$;
commit;

-- TEST 4: Back-to-back on port 1, 11:00-12:00 -----------------
begin;
do $$
declare
  cfg chargenet_test_cfg%rowtype;
  v_id bigint;
begin
  select * into cfg from chargenet_test_cfg;
  perform set_config('request.jwt.claims',
    json_build_object('sub', cfg.customer_a::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_id := create_booking(cfg.port_1, cfg.base_time + interval '1 hour',
                         cfg.base_time + interval '2 hours');
  insert into chargenet_test_ids values (4, v_id);
  raise notice 'TEST 4 PASS: back-to-back booking created, id %', v_id;
exception when others then
  raise notice 'TEST 4 FAIL: %', sqlerrm;
end $$;
commit;

-- TEST 5: Cancel test 4 booking, then rebook the same slot ----
begin;
do $$
declare
  cfg chargenet_test_cfg%rowtype;
  v_old bigint;
  v_id bigint;
  v_rows int;
begin
  select * into cfg from chargenet_test_cfg;
  select booking_id into v_old from chargenet_test_ids where test_no = 4;
  perform set_config('request.jwt.claims',
    json_build_object('sub', cfg.customer_a::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update bookings set status = 'cancelled'
   where id = v_old and status not in ('cancelled', 'completed');
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise notice 'TEST 5 FAIL: owner could not cancel the booking (0 rows updated). Check the RLS update policy on bookings.';
    return;
  end if;
  v_id := create_booking(cfg.port_1, cfg.base_time + interval '1 hour',
                         cfg.base_time + interval '2 hours');
  insert into chargenet_test_ids values (5, v_id);
  raise notice 'TEST 5 PASS: slot freed by cancellation and rebooked, new id %', v_id;
exception when others then
  raise notice 'TEST 5 FAIL: %', sqlerrm;
end $$;
commit;

-- TEST 6: Unauthenticated attempt (no customer) ---------------
begin;
do $$
declare
  cfg chargenet_test_cfg%rowtype;
  v_id bigint;
begin
  select * into cfg from chargenet_test_cfg;
  perform set_config('request.jwt.claims', '{}', true);
  execute 'set local role anon';
  v_id := create_booking(cfg.port_1, cfg.base_time + interval '3 hours',
                         cfg.base_time + interval '4 hours');
  insert into chargenet_test_ids values (6, v_id);
  raise notice 'TEST 6 FAIL: unauthenticated booking was accepted, id %', v_id;
exception when others then
  raise notice 'TEST 6 PASS: unauthenticated booking rejected: %', sqlerrm;
end $$;
commit;

-- TEST 7: Customer B cannot cancel or view A's booking --------
begin;
do $$
declare
  cfg chargenet_test_cfg%rowtype;
  v_a bigint;
  v_rows int;
  v_seen int;
begin
  select * into cfg from chargenet_test_cfg;
  select booking_id into v_a from chargenet_test_ids where test_no = 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', cfg.customer_b::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update bookings set status = 'cancelled' where id = v_a;
  get diagnostics v_rows = row_count;
  select count(*) into v_seen from bookings where id = v_a;
  if v_rows = 0 and v_seen = 0 then
    raise notice 'TEST 7 PASS: Customer B cannot cancel (0 rows) and cannot see Customer A booking';
  elsif v_rows = 0 then
    raise notice 'TEST 7 PARTIAL: Customer B cannot cancel, but can still see the booking. Add an owner SELECT policy (see 02_views_functions_triggers.sql). The app API also checks ownership.';
  else
    raise notice 'TEST 7 FAIL: Customer B cancelled Customer A booking. Add owner RLS policies before the demo.';
  end if;
exception when others then
  raise notice 'TEST 7 PASS (blocked with error): %', sqlerrm;
end $$;
commit;

-- TEST 8: End time before start time --------------------------
begin;
do $$
declare
  cfg chargenet_test_cfg%rowtype;
  v_id bigint;
begin
  select * into cfg from chargenet_test_cfg;
  perform set_config('request.jwt.claims',
    json_build_object('sub', cfg.customer_a::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_id := create_booking(cfg.port_1, cfg.base_time + interval '5 hours',
                         cfg.base_time + interval '4 hours');
  insert into chargenet_test_ids values (8, v_id);
  raise notice 'TEST 8 FAIL: end before start was accepted, id %. Add a check end_time > start_time.', v_id;
exception when others then
  raise notice 'TEST 8 PASS: end before start rejected: %', sqlerrm;
end $$;
commit;

-- TEST 9: Booking in the past ---------------------------------
begin;
do $$
declare
  cfg chargenet_test_cfg%rowtype;
  v_id bigint;
begin
  select * into cfg from chargenet_test_cfg;
  perform set_config('request.jwt.claims',
    json_build_object('sub', cfg.customer_a::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_id := create_booking(cfg.port_1, now() - interval '2 hours', now() - interval '1 hour');
  insert into chargenet_test_ids values (9, v_id);
  raise notice 'TEST 9 FAIL: past booking was accepted, id %. Add a past-time check in create_booking.', v_id;
exception when others then
  raise notice 'TEST 9 PASS: past booking rejected: %', sqlerrm;
end $$;
commit;

-- Cleanup: cancel every booking these tests created -----------
-- Rows are kept with status 'cancelled' as history.
begin;
do $$
declare
  v_count int;
begin
  update bookings set status = 'cancelled'
   where id in (select booking_id from chargenet_test_ids)
     and status not in ('cancelled', 'completed');
  get diagnostics v_count = row_count;
  raise notice 'Cleanup done: % test booking(s) cancelled. No rows were deleted.', v_count;
end $$;
commit;

-- Final look at the test bookings ------------------------------
select t.test_no, b.id, b.port_id, b.start_time, b.end_time, b.status
from chargenet_test_ids t
join bookings b on b.id = t.booking_id
order by t.test_no;
