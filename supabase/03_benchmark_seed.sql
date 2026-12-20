-- ============================================================
-- ChargeNet benchmark seed (500,000+ records)
-- ============================================================
-- Purpose:
--   Generate a large, realistic history so indexes, query
--   plans and reports can be demonstrated at scale.
--
-- What it creates:
--   * historical bookings with status 'completed' or
--     'cancelled', spread from January 2024 so every seeded
--     booking is in the past
--   * charging sessions and payments linked to those bookings
--   * one booking_audit row per booking, if the audit trigger
--     from 02_views_functions_triggers.sql is installed
--
-- Live schema note:
--   The charging_sessions and payments tables already exist
--   in the live Supabase project (verified 20 December 2026):
--     charging_sessions(id, booking_id, energy_kwh, total_cost,
--                       started_at, ended_at)
--     payments(id, booking_id, amount, method, status,
--              paid_at, created_at)
--   There is no port_id or amount_pkr column.
--   The CREATE TABLE IF NOT EXISTS statements below use these
--   exact live columns, so the script also runs on a fresh
--   database. On the live project they simply do nothing,
--   because the tables are already there.
--
-- Default sizes (change the variables in the DO block):
--   bookings 240,000 + sessions 200,000 + payments 60,000
--   + audit rows 240,000 (with trigger) = 740,000 generated
--   rows, plus the rows already in the database.
--   The largest table (bookings) is above 100,000 rows.
--   Bookings are 240,000 because charging_sessions allows
--   only one session per booking (unique booking_id), so the
--   216,000 completed bookings must cover 200,000 sessions.
--
-- Safety notes:
--   * Run 02_views_functions_triggers.sql first so the audit
--     trigger records the seeded bookings.
--   * Historical bookings use final states (completed or
--     cancelled), so the active-booking exclusion constraint
--     does not block them. They are also non-overlapping by
--     construction: each port gets back-to-back one-hour
--     bookings from 2024-01-01. With 12 ports, 240,000
--     bookings span about 20,000 hours per port, so the last
--     seeded booking ends in April 2026.
--   * Owners are taken from real auth.users rows, round-robin,
--     so foreign keys to auth.users stay valid. Create a few
--     app users first if auth.users is empty. Run
--     00_profile_trigger.sql first so every auth user also has
--     a profiles row for the bookings.user_id foreign key.
--   * On Supabase free plans the database size limit is about
--     500 MB. This seed measured 123 MB in total (tables,
--     indexes and audit rows) on a local PostgreSQL 16
--     replica on 20 December 2026, so it fits the free plan.
--     Prefer a direct psql connection over the web SQL
--     Editor, which may time out on long inserts. Running it
--     locally first is the safest option.
--   * Run this script once. An advisory lock makes a second
--     concurrent run wait, and then a guard stops it, so the
--     history is not inserted twice even if the script is
--     submitted two times at the same moment.
--   * If the web SQL Editor shows a connection error while
--     this script runs, do not click Run again. The first
--     run may still be finishing on the server; check the
--     row counts first. On a slow connection, splitting the
--     seed into separate bookings, sessions and payments
--     runs is the fallback.
--   * The generation is deterministic: the same formulas
--     always produce the same rows.
-- ============================================================

-- Benchmark tables (live column definitions) -------------------
-- On the live project these tables already exist, so these
-- statements do nothing there. They exist so the script can
-- also run on a fresh database.
-- The constraints below match the live project: one session
-- per booking, sessions must end after they start with
-- non-negative energy and cost, payment amounts must be
-- positive, methods are cash/card/simulated and statuses are
-- pending/successful/failed/refunded.
create table if not exists charging_sessions (
  id bigint generated always as identity primary key,
  booking_id bigint not null unique,
  energy_kwh numeric not null default 0 check (energy_kwh >= 0),
  total_cost numeric not null default 0 check (total_cost >= 0),
  started_at timestamptz,
  ended_at timestamptz,
  check (ended_at > started_at)
);

create table if not exists payments (
  id bigint generated always as identity primary key,
  booking_id bigint not null,
  amount numeric not null,
  method varchar not null,
  status varchar not null default 'pending',
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  constraint payments_amount_check check (amount > 0),
  constraint payments_method_check
    check (method in ('cash', 'card', 'simulated')),
  constraint payments_status_check
    check (status in ('pending', 'successful', 'failed', 'refunded'))
);

create index if not exists idx_sessions_booking
  on charging_sessions (booking_id);
create index if not exists idx_sessions_started
  on charging_sessions (started_at);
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
-- The web SQL Editor gives a statement 2 minutes by default,
-- but this seed can need longer on a slow connection, so the
-- limit is raised to 10 minutes for this run.
set statement_timeout = '10min';

do $$
declare
  -- Change these numbers to scale the benchmark.
  v_bookings int := 240000;
  v_sessions int := 200000;
  v_payments int := 60000;

  v_owner text;
  v_ports int[];
  v_users uuid[];
  v_nports int;
  v_nusers int;
  v_started timestamptz := clock_timestamp();
begin
  -- Keep the 10-minute statement timeout for the rest of
  -- this transaction. The SET just above this DO block is
  -- what gives this block itself its 10 minutes, because a
  -- statement's timeout timer starts when the statement
  -- starts; changing the setting here alone would be too
  -- late for the block already running.
  perform set_config('statement_timeout', '10min', true);

  -- Only one seed run may work at a time. If this script is
  -- submitted twice at the same moment, the second run waits
  -- here instead of inserting the same rows in parallel
  -- (parallel inserts can deadlock on the sessions table).
  -- When the first run finishes, the guard below stops the
  -- second run. The lock is released automatically when the
  -- transaction ends.
  perform pg_advisory_xact_lock(424242);

  -- Double-run guard: the bookings insert has no unique
  -- conflict target, so running this script twice would
  -- insert the history twice. The first seeded bookings start
  -- exactly at 2024-01-01 00:00+05, which real bookings do
  -- not, so their presence means the seed already ran.
  if exists (
    select 1 from bookings
    where start_time = timestamptz '2024-01-01 00:00:00+05'
      and status in ('completed', 'cancelled')
  ) then
    raise exception 'Benchmark seed already ran (seeded bookings found). Stopping so the history is not inserted twice.';
  end if;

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

  -- Safety check: the seed insert fills owner, port, times,
  -- status and created_at. If bookings has another required
  -- column without a default, stop and name it instead of
  -- failing halfway.
  declare
    v_missing text;
  begin
    select string_agg(column_name, ', ') into v_missing
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'bookings'
      and is_nullable = 'NO'
      and column_default is null
      and column_name not in ('id', v_owner, 'port_id', 'start_time', 'end_time', 'status', 'created_at');

    if v_missing is not null then
      raise exception 'bookings has required column(s) the seed does not fill: %. Add them to the insert in this script, then re-run.', v_missing;
    end if;
  end;

  raise notice 'Seeding % bookings across % ports and % users...',
    v_bookings, v_nports, v_nusers;

  -- Historical bookings: port cycles round-robin; each port
  -- receives back-to-back one-hour bookings from 2024-01-01,
  -- so no two bookings on a port overlap and every seeded
  -- booking ends in the past (April 2026 with 12 ports).
  -- created_at is set to the booking end time, as if the
  -- booking record was written when the charging finished.
  execute format($sql$
    insert into bookings (%I, port_id, start_time, end_time, status, created_at)
    select
      $1[1 + (g %% $3)],
      $2[1 + (g %% $4)],
      timestamptz '2024-01-01 00:00:00+05' + ((g / $4) * interval '1 hour'),
      timestamptz '2024-01-01 00:00:00+05' + ((g / $4) * interval '1 hour') + interval '1 hour',
      case when g %% 10 = 0 then 'cancelled' else 'completed' end,
      timestamptz '2024-01-01 00:00:00+05' + ((g / $4) * interval '1 hour') + interval '1 hour'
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
    -- Live columns: started_at/ended_at copy the booking
    -- times, energy_kwh is a deterministic energy value and
    -- total_cost is that energy at Rs 60 per kWh.
    insert into charging_sessions (booking_id, started_at, ended_at, energy_kwh, total_cost)
    select
      b.id,
      b.start_time,
      b.end_time,
      round((10 + (g % 50) * 0.7)::numeric, 2),
      round(((10 + (g % 50) * 0.7) * 60)::numeric, 2)
    from generate_series(1, v_sessions) as g
    join tmp_completed_bookings b on b.rn = 1 + (g % v_completed)
    on conflict do nothing;

    -- Payments: cycle through completed bookings.
    -- Live columns: amount in rupees, method cycles through
    -- card/cash/simulated, paid_at is the booking end time.
    -- Live check constraints: status must be 'successful'
    -- for a paid payment, and method must be one of
    -- cash, card, simulated.
    insert into payments (booking_id, amount, method, status, paid_at, created_at)
    select
      b.id,
      round((500 + (g % 40) * 25)::numeric, 2),
      (array['card', 'cash', 'simulated'])[1 + (g % 3)],
      'successful',
      b.end_time,
      b.end_time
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
