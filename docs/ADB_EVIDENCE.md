# ChargeNet Advanced Database Evidence

ChargeNet is an EV charging station discovery and booking
platform. Customers find charging stations, book a charging
port for a time slot, view their bookings and cancel bookings.
The database is PostgreSQL on Supabase, and the application is
deployed on Vercel.

This document records the database design and the measured
results. Two benchmark runs were made on 20 December 2026: a
large-scale run on a local PostgreSQL 16 replica of this same
schema design (880,045 rows, used for the before/after index
comparisons), and the benchmark seed run on the live Supabase
database itself (740,021 generated rows). Both are reported
below and labelled clearly. The SQL scripts in the `supabase/`
folder reproduce the same design and benchmark on Supabase.

## 1. Schema

| Table | Main columns | Purpose |
|---|---|---|
| cities | id, name | Cities served by ChargeNet |
| charging_stations | id, name, address, latitude, longitude, status, city_id | One row per charging station |
| charging_ports | id, station_id, connector_type, power_kw, status | One row per physical charging port |
| tariffs | station_id, price_per_kwh, valid_from, valid_until | Price history of a station |
| profiles | id, full_name, phone, role, created_at | One row per customer (id = Supabase Auth user id) |
| bookings | id, user_id, port_id, start_time, end_time, status, created_at | One row per booking; user_id references profiles(id) |
| booking_audit | id, booking_id, old_status, new_status, changed_at | Status history of every booking |
| charging_sessions | id, booking_id, energy_kwh, total_cost, started_at, ended_at | Completed charging history (benchmark) |
| payments | id, booking_id, amount, method, status, paid_at, created_at | Payment history (benchmark) |

Relationships:

- One city has many charging stations.
- One station has many charging ports and many tariffs.
- One port has many bookings over time.
- One customer profile has many bookings. `bookings.user_id`
  references `profiles(id)`, and the profile id is the
  Supabase Auth user id. A trigger
  (`supabase/00_profile_trigger.sql`) creates the profile row
  at signup, and the app creates it after login as a backup,
  so a new customer's first booking passes the foreign key.
- One booking has many audit rows, and its charging session
  and payment reference the booking.

The most important integrity rule is the exclusion constraint
`no_overlapping_active_bookings`. It uses the `btree_gist`
extension: for the same port, the time ranges of active
bookings must not overlap. PostgreSQL itself rejects a second
booking for the same port and time, so double booking is
impossible even if two customers submit at the same moment.

## 2. Normalization

The schema was checked table by table.

**1NF:** Every column holds one value. There are no repeating
groups: ports are rows in `charging_ports`, not columns like
port1, port2 on the station.

**2NF:** Every non-key attribute depends on the whole key of
its table. All tables use a single-column primary key, so no
partial dependency is possible. For example, connector type
and power depend on the port id only, and they are stored in
`charging_ports`, not repeated in bookings.

**3NF:** Non-key attributes do not depend on other non-key
attributes:

- A booking stores only the customer reference, the port
  reference, the times and the status. The station name, city
  and connector type are reached through joins, so they are
  stored in one place only. If a station changes its name, one
  row changes, not thousands of bookings.
- City name is stored in `cities`, not repeated on every
  station.
- Price history is stored in `tariffs` with validity dates,
  not overwritten on the station row.

**BCNF:** For these tables, every determinant is a candidate
key. `cities.name` is unique, the customer email is unique in
Supabase Auth, and a port is identified by its id (and by
station + port identity). No determinant outside a candidate
key decides another attribute.

One deliberate stored value is the booking time range used by
the exclusion constraint. It is derived from start_time and
end_time, and it exists so PostgreSQL can enforce the overlap
rule inside the database instead of trusting application code.

## 3. Benchmark data: 500,000+ records

The benchmark generated realistic booking history across the
stations and ports. Historical bookings use final states
(completed or cancelled) and non-overlapping slots per port
(two-hour slots in the local replica run; back-to-back
one-hour slots from 1 January 2024 in the live seed), so the
data follows the same rules as real bookings.

Real row counts from the benchmark run:

| Table | Rows |
|---|---|
| bookings | 300,006 |
| booking_audit | 300,007 |
| charging_sessions | 200,000 |
| payments | 60,000 |
| customers | 20,002 |
| ports | 24 |
| stations | 6 |
| **Total** | **880,045** |

The largest table is bookings with 300,006 rows, which is
above the 100,000 requirement, and the total is above
500,000. The bulk seed inserted 580,000 generated rows in
about 20 seconds; the audit trigger added one audit row per
booking. The finished benchmark database was 202 MB.

The script `supabase/03_benchmark_seed.sql` reproduces this
seed. Its default size is 240,000 bookings, 200,000 sessions
and 60,000 payments, plus one audit row per booking when the
trigger from `02_views_functions_triggers.sql` is installed,
which gives 740,000 generated rows. Bookings are 240,000
because the live database allows only one charging session
per booking, so the 216,000 completed bookings must cover
200,000 sessions. Owners are taken from real `auth.users`
rows so foreign keys stay valid. The script targets the live
charging_sessions and payments columns (energy_kwh,
total_cost, started_at, ended_at; amount, method, status,
paid_at, created_at) and the live check rules: payment
status `successful`, methods cash, card and simulated, and
positive amounts. Both tables already exist in the live
project, so its CREATE TABLE statements only take effect on a
fresh database. The script is safe against being submitted
twice: an advisory lock makes a second concurrent run wait
and a guard then stops it, and the statement timeout is
raised to 10 minutes because the web SQL Editor default of
2 minutes is too short on a slow connection.

The script was validated on 20 December 2026 on a local
PostgreSQL 16 replica carrying the same live constraints. It
produced exactly 240,000 bookings (216,000 completed and
24,000 cancelled), 200,000 sessions, 60,000 payments and
240,000 audit rows in 19.0 seconds, and the seeded database
measured 123 MB. After seeding, the port schedule query used
a Bitmap Index Scan on `idx_bookings_port_start` (0.239 ms)
and the customer history query used an Index Scan on
`idx_bookings_owner_start` (0.037 ms). These are replica
results; the live Supabase run is reported next.

### Live Supabase run (20 December 2026)

The seed was then run on the live Supabase project
(`chargenet`) on 20 December 2026. Because the web SQL Editor
twice resubmitted the script after a connection error (one
run doubled the data and was cleaned up, the next deadlocked
and rolled back with no partial data), the final live run was
split into separate steps — tables, bookings, sessions,
payments, then verification — each with an advisory lock and
a 10-minute statement timeout, the same protections now in
the script. It completed cleanly.

Live row counts after seeding:

| Table | Rows |
|---|---|
| bookings | 240,007 |
| booking_audit | 240,014 |
| charging_sessions | 200,000 |
| payments | 60,000 |
| cities | 3 |
| charging_stations | 6 |
| charging_ports | 12 |
| tariffs | 6 |
| **Generated total** | **740,021** |

Of the 240,007 bookings, 216,000 are completed and 24,007
are cancelled (24,000 seeded plus the 7 cancelled bookings
from the live test runs in `docs/TESTING.md`, which are kept
as history). The seeded history runs from 1 January 2024,
00:00 PKT to 13 April 2026, 08:00 PKT, so every seeded
booking is in the past. The live database measured 259 MB
after seeding, inside the free-plan limit.

Live query plans after seeding (`EXPLAIN ANALYZE`):

- One port's schedule for one week (port 1, 1–8 June 2025):
  Index Scan using `idx_bookings_start_time`, 168 rows,
  execution time **0.658 ms**. The planner chose the
  start-time index and filtered `port_id` on the returned
  rows; the plan is still an index scan over a 240,007-row
  table, with no sequential scan.
- One customer's latest 20 bookings: Index Scan using
  `idx_bookings_owner_start`, execution time **1.023 ms**.

So the live database itself now holds 740,021 generated
records with the largest table (bookings) at 240,007 rows,
above the 500,000 total and 100,000 largest-table
requirements, and the demo booking flow runs against this
same seeded database.

## 4. Indexes and query plans

Three queries were measured with `EXPLAIN ANALYZE` before and
after creating indexes. Each query was run once as a warm-up
before its timed run, before and after.

| Query | Before indexes | After indexes | Improvement |
|---|---|---|---|
| Q1: Lahore bookings and revenue, June 2026 | 72.382 ms | 3.489 ms | 20.7x faster |
| Q2: One port's schedule for one week | 38.804 ms | 0.397 ms | 97.7x faster |
| Q3: One customer's latest 20 bookings | 32.587 ms | 0.406 ms | 80.3x faster |

Before the indexes, all three queries used parallel sequential
scans on bookings: PostgreSQL read the whole table to find a
few rows. After the indexes, Q1 and Q2 use
`idx_bookings_port_start` and Q3 uses
`idx_bookings_customer_start`, so PostgreSQL jumps directly to
the matching rows.

Indexes in `supabase/01_indexes.sql`:

- `idx_bookings_port_start` on bookings(port_id, start_time)
- `idx_bookings_owner_start` on bookings(owner, start_time)
- `idx_bookings_status_start` on bookings(status, start_time)
- `idx_stations_city_status` on charging_stations(city_id, status)
- `idx_ports_station_status` on charging_ports(station_id, status)
- `idx_ports_connector` on charging_ports(connector_type)
- `idx_tariffs_station_valid` on tariffs(station_id, valid_from)

The exclusion constraint keeps its own GiST index for overlap
checks. Because it only covers active bookings, that index
stays small even when the bookings table is large.

## 5. Views, functions and triggers

Defined in `supabase/02_views_functions_triggers.sql`:

- **View `station_availability`** — one row per station with
  city, total ports, available ports and the tariff valid
  today. The station list page needs exactly this shape.
- **View `booking_details`** — a booking joined with its port,
  station and city. The My Bookings page shows this data.
- **Function `create_booking(p_port_id, p_start_time,
  p_end_time)`** — creates a booking for the logged-in
  customer. It rejects unauthenticated calls, end times that
  are not after the start time, and past bookings. The
  exclusion constraint rejects overlaps. The customer identity
  comes from the Supabase Auth session on the server, never
  from a value sent by the browser.
- **Function `cancel_booking(p_booking_id)`** — cancels the
  caller's own future booking. It rejects other customers'
  bookings and bookings that already started, finished or
  were cancelled. The row is kept with status `cancelled`.
- **Trigger `trg_booking_audit`** — writes every insert and
  status change into `booking_audit`, so the full history of
  a booking can be shown.
- **Trigger `trg_bookings_updated_at`** — refreshes
  `updated_at` on update when that column exists.

Row Level Security is enabled on every table in the live
database. Customers can select and update only their own
bookings (`auth.uid() = user_id`); the live database already
had the select policy, and script 02 adds the update policy
that cancellation needs. Booking inserts go through the
`create_booking()` function, which is SECURITY DEFINER and
checks the logged-in user itself. The station catalogue
(cities, stations, ports, tariffs) is publicly readable.

## 6. Transactions and ACID

Booking creation is one transaction: the function validates
the request and inserts the row, and the exclusion constraint
checks overlap inside the same transaction. Either the whole
booking is stored or nothing is.

Measured ACID demo:

- A booking inserted inside a transaction and rolled back
  left **0 rows**, the same as before the transaction. A
  failed attempt cannot leave half-written data (atomicity).
- The same booking committed left **1 row** (booking 571199),
  and it stayed stored after commit (durability).
- Both transactions had to pass the table checks and the
  exclusion constraint (consistency).
- Isolation is shown by the concurrency test below.

## 7. Concurrency and deadlock handling

Ten sessions booked the same port for the same time at the
same moment, each with a different customer:

- Successful bookings: **1**
- Rejected by `no_overlapping_active_bookings`: **9**
- Other errors: **0**
- Confirmed bookings stored for that port and time: **1**

The exclusion constraint makes conflicting inserts wait for
the outcome of the first one and then fail cleanly with a
constraint error, which the API turns into the message "That
port is already booked for this time." This is contention
handling, not a deadlock: each booking transaction inserts
one row in one table, so there is no lock-ordering cycle.
Deadlocks need two transactions locking rows in opposite
orders; ChargeNet avoids that pattern by keeping booking and
cancellation as single-row updates in a fixed order (booking
row first, audit row written by the trigger afterwards). If
PostgreSQL ever did detect a deadlock, it would abort one
transaction with a clear error and the customer could retry;
no partial booking would remain.

## 8. Fragmentation, replication and distributed queries

This section is deliberately honest about what is real and
what is simulated.

**What ChargeNet runs on:** one PostgreSQL database (Supabase
managed PostgreSQL, one primary in one region). A single
PostgreSQL instance is **not** physically distributed, and
this project does not claim otherwise.

**Fragmentation (simulated, with real evidence):** the
benchmark database was partitioned by city into Lahore,
Islamabad and Karachi partitions:

| Partition | Rows |
|---|---|
| bookings_lahore | 100,006 |
| bookings_islamabad | 100,000 |
| bookings_karachi | 100,000 |

A Lahore-only query scanned only `bookings_lahore` in its
`EXPLAIN ANALYZE` plan (execution time 11.284 ms). PostgreSQL
skipped the other partitions because the query asked for
Lahore only. This is partition pruning, and it demonstrates
horizontal fragmentation logically: rows are divided by a
predicate (city) and queries touch only the needed fragment.
The partitions live in the same database on the same machine,
so this is a simulation of fragmentation, not physical
distribution.

**Replication (design, not claimed as performed):** a real
distributed version would run separate PostgreSQL servers.
The primary would accept writes; replicas would copy changes
using streaming replication (physical, byte-level) or logical
replication (publications and subscriptions, table-level).
Read queries could go to replicas, which spreads load but
introduces replication lag: a replica may be milliseconds to
seconds behind the primary, so a just-created booking might
not appear on a replica immediately. ChargeNet bookings must
read their own writes, so booking reads stay on the primary
in this design. On Supabase, read replicas depend on the
plan; the project plan must be checked before claiming them.

**Node failure and recovery (design):** with a primary and a
replica, failure of the primary is handled by promoting the
replica (failover), then pointing the application to the new
primary and rebuilding the old node as a replica when it
returns. Point-in-time recovery from backups covers data
loss. These steps are documented as the design; they were
not performed on live separate nodes in this project.

**Distributed queries (design):** if city fragments lived on
different servers, a query such as "available ports in all
cities" would either run through `postgres_fdw` foreign
tables on one coordinator, or the application would query
each node and merge results. The `station_availability` view
shows the single-node form of that query; the partitioned
demo shows how the planner prunes fragments, which is the
same idea a distributed planner uses to skip nodes.

## 9. How to reproduce

Run the scripts in this order:

1. `supabase/00_profile_trigger.sql` — creates each
   customer's profiles row at signup (needed by the
   bookings.user_id foreign key) and backfills existing
   users.
2. `supabase/02_views_functions_triggers.sql` — views,
   cancel function, audit trigger, RLS policies.
3. `supabase/03_benchmark_seed.sql` — 740,000 generated rows
   in bookings, charging_sessions, payments and
   booking_audit, with count verification at the end. The
   sessions and payments tables already exist live, so the
   script creates them only on a fresh database. Run it once:
   an advisory lock plus a guard stop a duplicate run, and
   the script raises the statement timeout to 10 minutes
   because the web SQL Editor default is 2 minutes. If the
   editor shows a connection error during the run, do not
   click Run again; the first run may still be finishing on
   the server, so check the row counts first.
4. The EXPLAIN ANALYZE queries in `supabase/01_indexes.sql`
   **before** creating indexes (comment out the CREATE INDEX
   part for the first run), to see sequential scans.
5. `supabase/01_indexes.sql` — create the indexes, then run
   the same EXPLAIN ANALYZE queries again to see index scans
   and lower execution times.
6. `supabase/04_booking_tests.sql` — the nine booking tests
   against the live schema (see `docs/TESTING.md`).

Run the benchmark on a test database or locally first. On
Supabase, check the plan's database size limit before seeding,
and prefer a direct psql connection for the long insert.

## 10. Viva questions and short answers

**Q1. How does ChargeNet stop double booking?**
A PostgreSQL exclusion constraint on the bookings table. For
the same port, active booking time ranges cannot overlap, so
the database itself rejects the second booking.

**Q2. Why an exclusion constraint and not only application
checks?**
Application checks have a race: two requests can both pass
the check at the same moment. The constraint is enforced
inside the insert transaction, so exactly one wins.

**Q3. What happened in your concurrency test?**
Ten sessions booked the same port and time together. One
succeeded and nine received the exclusion-constraint error.
Only one confirmed booking was stored.

**Q4. How many records did you generate?**
880,045 rows in total in the local benchmark run. The largest
table, bookings, had 300,006 rows. Sessions had 200,000 and
payments 60,000. The live Supabase database was also seeded:
740,021 generated rows, with bookings at 240,007 rows.

**Q5. What did indexes change?**
Queries stopped scanning the whole bookings table. The port
schedule query went from 38.804 ms to 0.397 ms, about 98
times faster, and the plan changed from sequential scan to
index scan.

**Q6. Is your schema normalized?**
Yes, to 3NF and BCNF. Facts are stored once: city in cities,
connector in ports, price history in tariffs. A booking
stores only references, times and status.

**Q7. How do you show ACID?**
A rolled-back booking left 0 rows and a committed booking
left 1 row. The constraint checks run inside the same
transaction, and the concurrency test shows isolation.

**Q8. Can one customer cancel another customer's booking?**
No. The API and the cancel function check that the booking
owner equals the logged-in user, and RLS policies limit rows
to their owner. The test for this passed.

**Q9. Is your database distributed?**
No. It is one PostgreSQL instance on Supabase. I demonstrated
city partitioning with partition pruning as a logical
fragmentation simulation, and documented real replication
and failover as design, without claiming separate live
nodes.

**Q10. Why are cancelled bookings kept instead of deleted?**
History and audit. A cancelled booking frees its time slot
because the exclusion constraint only covers active bookings,
and the audit trigger keeps the full status history.
