-- ============================================================
-- ChargeNet views, functions, triggers and RLS policies
-- ============================================================
-- Run order: run this file before 03_benchmark_seed.sql so the
-- audit trigger also records the benchmark rows.
--
-- Contents:
--   1. View station_availability
--   2. View booking_details
--   3. Function cancel_booking(p_booking_id)
--   4. Audit table + trigger on bookings
--   5. updated_at trigger (only if the column exists)
--   6. RLS owner policies (only if RLS is already enabled)
--   7. Table grants for the app roles
--
-- The bookings owner column is user_id (verified against the
-- live Supabase schema on 20 December 2026). Run
-- 00_profile_trigger.sql before this file so every customer
-- has a profiles row for the bookings.user_id foreign key.
-- ============================================================

-- 1. Station availability -------------------------------------
-- One row per station: total ports, available ports and the
-- tariff that is valid today.
create or replace view station_availability as
select
  s.id as station_id,
  s.name as station_name,
  c.name as city,
  s.address,
  s.status as station_status,
  count(p.id) as total_ports,
  count(p.id) filter (where p.status = 'available') as available_ports,
  t.price_per_kwh as current_price_per_kwh
from charging_stations s
join cities c on c.id = s.city_id
left join charging_ports p on p.station_id = s.id
left join lateral (
  select price_per_kwh
  from tariffs
  where station_id = s.id
    and valid_from <= now()
    and (valid_until is null or valid_until >= now())
  order by valid_from desc
  limit 1
) t on true
group by s.id, s.name, c.name, s.address, s.status, t.price_per_kwh;

-- 2. Booking details -------------------------------------------
-- A booking joined with its port, station and city. The app
-- uses the same join for the My Bookings page.
create or replace view booking_details as
select
  b.id as booking_id,
  b.port_id,
  p.connector_type,
  p.power_kw,
  s.name as station_name,
  s.address as station_address,
  c.name as city,
  b.start_time,
  b.end_time,
  b.status
from bookings b
join charging_ports p on p.id = b.port_id
join charging_stations s on s.id = p.station_id
join cities c on c.id = s.city_id;

-- 3. cancel_booking ---------------------------------------------
-- Cancels one booking of the logged-in customer.
-- Rules: the caller must be logged in, the booking must belong
-- to the caller (bookings.user_id = auth.uid()), it must not
-- already be cancelled or completed, and its start time must
-- be in the future. The row is kept with status 'cancelled';
-- it is never deleted.
-- The function is SECURITY INVOKER (the default), so Row Level
-- Security also applies: the bookings UPDATE policy in
-- section 6 below is what lets the owner update their row.
-- The application API performs the same checks before updating.
create or replace function cancel_booking(p_booking_id bigint)
returns text
language plpgsql
as $$
declare
  v_status text;
  v_start timestamptz;
  v_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated: a logged-in customer is required';
  end if;

  select status, start_time, user_id
    into v_status, v_start, v_owner
    from bookings
   where id = p_booking_id;

  if not found then
    raise exception 'booking % not found', p_booking_id;
  end if;

  if v_owner is distinct from auth.uid() then
    raise exception 'booking % does not belong to this customer', p_booking_id;
  end if;

  if v_status in ('cancelled', 'completed') then
    raise exception 'booking % is already % and cannot be cancelled', p_booking_id, v_status;
  end if;

  if v_start <= now() then
    raise exception 'booking % has already started and cannot be cancelled', p_booking_id;
  end if;

  update bookings
     set status = 'cancelled'
   where id = p_booking_id
     and user_id = auth.uid();

  return 'cancelled';
end;
$$;

-- 4. Booking audit ----------------------------------------------
-- Every insert and every status change is recorded, so the
-- history of a booking can be shown and checked.
create table if not exists booking_audit (
  id bigint generated always as identity primary key,
  booking_id bigint not null,
  old_status text,
  new_status text not null,
  changed_at timestamptz not null default now()
);

create index if not exists idx_booking_audit_booking
  on booking_audit (booking_id, changed_at);

-- SECURITY DEFINER so the audit insert works no matter which
-- role changed the booking (a logged-in customer cancelling
-- their booking has no direct rights on booking_audit).
create or replace function log_booking_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into booking_audit (booking_id, old_status, new_status)
    values (new.id, null, new.status);
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
    insert into booking_audit (booking_id, old_status, new_status)
    values (new.id, old.status, new.status);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_booking_audit on bookings;
create trigger trg_booking_audit
after insert or update of status on bookings
for each row execute function log_booking_status_change();

-- Customers may read the audit history of their own bookings.
-- Inserts happen only through the SECURITY DEFINER trigger
-- function above.
grant select, insert on booking_audit to authenticated;
alter table booking_audit enable row level security;
drop policy if exists "Users can view their own booking audit" on booking_audit;
create policy "Users can view their own booking audit"
  on booking_audit for select to authenticated
  using (exists (
    select 1 from bookings b
    where b.id = booking_audit.booking_id
      and b.user_id = auth.uid()
  ));

-- 5. updated_at trigger (only if the column exists) -------------
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'bookings'
      and column_name = 'updated_at'
  ) then
    execute $sql$
      create or replace function set_bookings_updated_at()
      returns trigger
      language plpgsql
      as $body$
      begin
        new.updated_at := now();
        return new;
      end;
      $body$;
    $sql$;
    execute 'drop trigger if exists trg_bookings_updated_at on bookings';
    execute 'create trigger trg_bookings_updated_at before update on bookings
             for each row execute function set_bookings_updated_at()';
    raise notice 'updated_at trigger created on bookings';
  else
    raise notice 'bookings.updated_at does not exist; updated_at trigger skipped';
  end if;
end $$;

-- 6. RLS owner policies ------------------------------------------
-- Verified live state (20 December 2026): Row Level Security
-- is enabled on every public table. bookings already has the
-- SELECT policy "Users can view their own bookings"
-- (auth.uid() = user_id), but it has NO update policy, so
-- cancelling a booking through the API would update 0 rows.
-- This section adds the missing UPDATE policy and re-creates
-- the SELECT policy with the same name and rule, so running
-- the file again is safe (drop policy if exists + create).
--
-- No INSERT policy is needed for bookings: the
-- create_booking() function is SECURITY DEFINER and inserts
-- the row itself after checking auth.uid().
--
-- Policy plan:
--   bookings: a customer can select and update only their
--             own rows (user_id = auth.uid()).
--   cities, charging_stations, charging_ports, tariffs:
--             everyone can read (the station list is public);
--             writes stay with the service role / dashboard.
--
-- Policies only limit rows. Section 7 adds the matching table
-- grants, without which the role cannot attempt the operation
-- at all.
do $$
declare
  v_rls boolean;
begin
  select rowsecurity into v_rls
  from pg_tables
  where schemaname = 'public' and tablename = 'bookings';

  if not coalesce(v_rls, false) then
    raise notice 'RLS policies skipped: RLS is not enabled on bookings. Enable it deliberately (alter table bookings enable row level security;), then re-run this section.';
    return;
  end if;

  drop policy if exists "Users can view their own bookings" on bookings;
  create policy "Users can view their own bookings"
    on bookings for select to authenticated
    using (auth.uid() = user_id);

  drop policy if exists "Users can update their own bookings" on bookings;
  create policy "Users can update their own bookings"
    on bookings for update to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

  raise notice 'Owner SELECT and UPDATE policies ensured on bookings (user_id = auth.uid())';
end $$;

-- Public read policies for the station catalogue tables,
-- again only where RLS is already enabled.
do $$
declare
  v_table text;
  v_rls boolean;
begin
  foreach v_table in array array['cities', 'charging_stations', 'charging_ports', 'tariffs'] loop
    select rowsecurity into v_rls
    from pg_tables
    where schemaname = 'public' and tablename = v_table;

    if coalesce(v_rls, false) then
      if not exists (select 1 from pg_policies
                     where schemaname = 'public' and tablename = v_table
                       and policyname = v_table || '_public_read') then
        execute format(
          'create policy %I on %I for select to anon, authenticated using (true)',
          v_table || '_public_read', v_table);
        raise notice 'Public read policy created on %', v_table;
      end if;
    else
      raise notice 'RLS not enabled on %; public read policy skipped', v_table;
    end if;
  end loop;
end $$;

-- 7. Table grants -------------------------------------------------
-- Grants and RLS policies do two different jobs, and both are
-- needed. A grant lets a role try an operation on a table at
-- all (for example, UPDATE on bookings). The RLS policies in
-- section 6 then limit which rows that role can touch (only
-- rows where user_id = auth.uid()). A policy without the grant
-- is not enough: the update is refused with "permission denied
-- for table bookings" before the policy is even checked. This
-- was seen live on 20 December 2026, when the owner-cancel test
-- failed because the authenticated role had the UPDATE policy
-- but not the UPDATE grant.
--
-- Grants are safe to run again: granting a privilege a role
-- already has changes nothing.
grant select, insert, update on public.bookings to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.booking_audit to authenticated;

-- The station catalogue is public, so both app roles may read
-- it. Writes stay with the service role / dashboard.
grant select on public.cities to anon, authenticated;
grant select on public.charging_stations to anon, authenticated;
grant select on public.charging_ports to anon, authenticated;
grant select on public.tariffs to anon, authenticated;

-- Quick checks ---------------------------------------------------
select * from station_availability order by city, station_name;
select count(*) as booking_details_rows from booking_details;
