-- ============================================================
-- ChargeNet indexes
-- ============================================================
-- Run this in the Supabase SQL Editor (or psql) once.
-- Every index uses IF NOT EXISTS, so running the file again is
-- safe. The owner-column index is created by a DO block that
-- first checks which owner column the bookings table really
-- has (customer_id, user_id or profile_id).
--
-- The exclusion constraint no_overlapping_active_bookings keeps
-- its own GiST index for overlap checks. The indexes below are
-- for the normal application queries: port schedules, customer
-- booking history, station lists and tariffs.
-- ============================================================

-- Port schedule: "show bookings of this port in this time range"
-- Also used by availability checks before booking.
create index if not exists idx_bookings_port_start
  on bookings (port_id, start_time);

-- Status reports: "show confirmed/cancelled bookings by time"
create index if not exists idx_bookings_status_start
  on bookings (status, start_time);

-- Customer history: "show my latest bookings"
-- The owner column name is checked first, then the matching
-- index is created.
do $$
declare
  v_owner text;
begin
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
    raise notice 'No owner column found on bookings (checked customer_id, user_id, profile_id). Owner index skipped.';
  else
    execute format(
      'create index if not exists idx_bookings_owner_start on bookings (%I, start_time desc)',
      v_owner
    );
    raise notice 'Owner index created on bookings.%(start_time)', v_owner;
  end if;
end $$;

-- Station list by city: "show active stations in Lahore"
create index if not exists idx_stations_city_status
  on charging_stations (city_id, status);

-- Ports of a station: "show available ports of this station"
create index if not exists idx_ports_station_status
  on charging_ports (station_id, status);

-- Connector search: "show CCS ports"
create index if not exists idx_ports_connector
  on charging_ports (connector_type);

-- Current tariff: "price of this station valid today"
create index if not exists idx_tariffs_station_valid
  on tariffs (station_id, valid_from desc);

analyze bookings;
analyze charging_stations;
analyze charging_ports;
analyze tariffs;

-- ============================================================
-- Check the indexes with EXPLAIN ANALYZE
-- Run these after the indexes are created. Each plan should
-- show an Index Scan (or Bitmap Index Scan), not a Seq Scan
-- on bookings.
-- ============================================================

-- Q1: bookings of one port in a one-week window
explain analyze
select id, start_time, end_time, status
from bookings
where port_id = (select min(id) from charging_ports)
  and start_time >= now()
  and start_time < now() + interval '7 days'
order by start_time;

-- Q2: confirmed bookings in a one-month window
explain analyze
select count(*)
from bookings
where status = 'confirmed'
  and start_time >= date_trunc('month', now())
  and start_time < date_trunc('month', now()) + interval '1 month';

-- Q3: active stations in one city with available ports
explain analyze
select s.id, s.name, count(p.id) as available_ports
from charging_stations s
join charging_ports p on p.station_id = s.id and p.status = 'available'
where s.status = 'active'
group by s.id, s.name
order by s.name;

-- Q4: latest bookings of one customer
-- Replace the UUID with a real customer id from
-- Authentication > Users, and use the real owner column name
-- if it is not customer_id.
-- explain analyze
-- select id, port_id, start_time, end_time, status
-- from bookings
-- where customer_id = '00000000-0000-0000-0000-000000000000'
-- order by start_time desc
-- limit 20;
