-- ============================================================
-- ChargeNet benchmark seed (500,000+ records)
-- ============================================================
-- Purpose:
--   Generate a large, realistic history so indexes, query
--   plans and reports can be demonstrated at scale.
--
-- What it creates:
--   * charging_sessions and payments tables (benchmark tables
--     for completed charging history; the live booking flow
--     does not depend on them)
--   * historical bookings with status 'completed' or
--     'cancelled', spread over 2025-2026
--   * charging sessions and payments linked to those bookings
--   * one booking_audit row per booking, if the audit trigger
--     from 02_views_functions_triggers.sql is installed
--
-- Default sizes (change the variables in the DO block):
--   bookings 120,000 + sessions 200,000 + payments 60,000
--   + audit rows 120,000 (with trigger) = 500,000 generated
--   rows, plus the rows already in the database.
--   The largest table (bookings) is above 100,000 rows.
--   For the full local benchmark size, set bookings to 300,000.
--
-- Safety notes:
--   * Run 02_views_functions_triggers.sql first so the audit
--     trigger records the seeded bookings.
--   * Historical bookings use final states (completed or
--     cancelled), so the active-booking exclusion constraint
--     does not block them. They are also non-overlapping by
--     construction: each port gets one-hour bookings in
--     two-hour slots.
--   * Owners are taken from real auth.users rows, round-robin,
--     so foreign keys to auth.users stay valid. Create a few
--     app users first if auth.users is empty.
--   * On Supabase free plans the database size limit is about
--     500 MB. This seed is roughly 150-250 MB with indexes and
--     audit rows. Check the plan limit first, and prefer a
--     direct psql connection over the web SQL Editor, which
--     may time out on long inserts. Running it locally first
--     is the safest option.
--   * The generation is deterministic: the same formulas
--     always produce the same rows.
-- ============================================================

-- Benchmark tables ----------------------------------------------
create table if not exists charging_sessions (
  id bigint generated always as identity primary key,
  booking_id bigint not null,
  port_id int not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  energy_kwh numeric(10, 2) not null,
  status text not null default 'completed'
);

create table if not exists payments (
  id bigint generated always as identity primary key,
  booking_id bigint not null,
  amount_pkr numeric(12, 2) not null,
  method text not null,
  paid_at timestamptz not null,
  status text not null default 'paid'
);

create index if not exists idx_sessions_booking
  on charging_sessions (booking_id);
create index if not exists idx_sessions_port_time
  on charging_sessions (port_id, started_at);
create index if not exists idx_payments_booking
  on payments (booking_id);

-- Add foreign keys to bookings when the id types allow it.
do $$
declare
  v_type text;
begin
  select data_type into v_type
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'bookings'
    and column_name = 'id';

  if v_type in ('bigint', 'integer', 'smallint') then
    if not exists (select 1 from pg_constraint where conname = 'fk_sessions_booking') then
      execute 'alter table charging_sessions add constraint fk_sessions_booking
               foreign key (booking_id) references bookings (id)';
    end if;
    if not exists (select 1 from pg_constraint where conname = 'fk_payments_booking') then
      execute 'alter table payments add constraint fk_payments_booking
               foreign key (booking_id) references bookings (id)';
    end if;
    raise notice 'Foreign keys to bookings added (bookings.id is %)', v_type;
  else
    raise notice 'bookings.id type is %; foreign keys skipped, booking_id stays a logical reference', v_type;
  end if;
end $$;

-- Seed -----------------------------------------------------------
do $$
declare
  -- Change these numbers to scale the benchmark.
  v_bookings int := 120000;
  v_sessions int := 200000;
  v_payments int := 60000;

  v_owner text;
  v_ports int[];
  v_users uuid[];
  v_nports int;
  v_nusers int;
  v_started timestamptz := clock_timestamp();
begin
  -- Detect the bookings owner column.
  select column_name into v_owner
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'bookings'
    and column_name in ('customer_id', 'user_id', 'profile_id')
  order by case column_name
             when 'customer_id' then 1
             when 'user_id' then 2
             else 3
           end
  limit 1;

  if v_owner is null then
    raise exception 'No owner column found on bookings (checked customer_id, user_id, profile_id). Seed stopped.';
  end if;

  select array_agg(id order by id) into v_ports from charging_ports;
  select array_agg(id order by created_at) into v_users from auth.users;

  v_nports := coalesce(array_length(v_ports, 1), 0);
  v_nusers := coalesce(array_length(v_users, 1), 0);

  if v_nports = 0 then
    raise exception 'charging_ports is empty. Add stations and ports before seeding.';
  end if;
  if v_nusers = 0 then
    raise exception 'auth.users is empty. Create at least one app user before seeding.';
  end if;

  -- Safety check: the seed insert fills owner, port, times and
  -- status. If bookings has another required column without a
  -- default, stop and name it instead of failing halfway.
  declare
    v_missing text;
  begin
    select string_agg(column_name, ', ') into v_missing
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'bookings'
      and is_nullable = 'NO'
      and column_default is null
      and column_name not in ('id', v_owner, 'port_id', 'start_time', 'end_time', 'status');

    if v_missing is not null then
      raise exception 'bookings has required column(s) the seed does not fill: %. Add them to the insert in this script, then re-run.', v_missing;
    end if;
  end;

  raise notice 'Seeding % bookings across % ports and % users...',
    v_bookings, v_nports, v_nusers;

  -- Historical bookings: port cycles round-robin; each port
  -- receives one-hour bookings in two-hour slots from
  -- 2025-01-01, so no two bookings on a port overlap.
  execute format($sql$
    insert into bookings (%I, port_id, start_time, end_time, status)
    select
      $1[1 + (g %% $3)],
      $2[1 + (g %% $4)],
      timestamptz '2025-01-01 00:00:00+05' + ((g / $4) * interval '2 hours'),
      timestamptz '2025-01-01 00:00:00+05' + ((g / $4) * interval '2 hours') + interval '1 hour',
      case when g %% 10 = 0 then 'cancelled' else 'completed' end
    from generate_series(1, $5) as g
    on conflict do nothing
  $sql$, v_owner)
  using v_users, v_ports, v_nusers, v_nports, v_bookings;

  raise notice 'Bookings seeded in % seconds',
    round(extract(epoch from clock_timestamp() - v_started)::numeric, 1);

  -- Number the completed bookings once in an indexed temp
  -- table, so sessions and payments can cycle through them
  -- with fast index lookups instead of repeated scans.
  create temp table tmp_completed_bookings on commit drop as
  select row_number() over (order by id)::int as rn,
         id, port_id, start_time, end_time
  from bookings
  where status = 'completed';

  create unique index on tmp_completed_bookings (rn);

  declare
    v_completed int;
  begin
    select count(*) into v_completed from tmp_completed_bookings;

    if v_completed = 0 then
      raise exception 'No completed bookings found. Sessions and payments need completed bookings.';
    end if;

    -- Charging sessions: cycle through completed bookings.
    insert into charging_sessions (booking_id, port_id, started_at, ended_at, energy_kwh, status)
    select
      b.id,
      b.port_id,
      b.start_time,
      b.end_time,
      round((10 + (g % 50) * 0.7)::numeric, 2),
      'completed'
    from generate_series(1, v_sessions) as g
    join tmp_completed_bookings b on b.rn = 1 + (g % v_completed)
    on conflict do nothing;

    -- Payments: cycle through completed bookings.
    insert into payments (booking_id, amount_pkr, method, paid_at, status)
    select
      b.id,
      round((500 + (g % 40) * 25)::numeric, 2),
      (array['card', 'wallet', 'bank'])[1 + (g % 3)],
      b.end_time,
      'paid'
    from generate_series(1, v_payments) as g
    join tmp_completed_bookings b on b.rn = 1 + (g % v_completed)
    on conflict do nothing;
  end;

  raise notice 'Seed finished in % seconds',
    round(extract(epoch from clock_timestamp() - v_started)::numeric, 1);
end $$;

analyze bookings;
analyze charging_sessions;
analyze payments;

-- Verification: row counts ---------------------------------------
select 'cities' as table_name, count(*) as rows from cities
union all select 'charging_stations', count(*) from charging_stations
union all select 'charging_ports', count(*) from charging_ports
union all select 'tariffs', count(*) from tariffs
union all select 'bookings', count(*) from bookings
union all select 'booking_audit', count(*) from booking_audit
union all select 'charging_sessions', count(*) from charging_sessions
union all select 'payments', count(*) from payments
order by rows desc;

-- Verification: largest table and grand total ---------------------
select
  (select count(*) from bookings) as bookings_rows,
  (select count(*) from bookings)
    + (select count(*) from booking_audit)
    + (select count(*) from charging_sessions)
    + (select count(*) from payments) as generated_rows_total;
