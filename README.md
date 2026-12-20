# ChargeNet — EV Charging Station Discovery and Booking

ChargeNet helps EV drivers in Pakistan find charging stations,
check real port availability, and book a charging slot online.
It was built as an Advanced Database semester project at
Bahria University, with the database rules enforced inside
PostgreSQL itself.

**Live demo:** https://chargenet-xi.vercel.app

Demo accounts for trying the live app (passwords are shared
with the project submission, not stored in this repository):

- demo1@chargenet.app
- demo2@chargenet.app

The demo account demo1@chargenet.app already holds two
confirmed sample bookings for 21 December 2026 at Gulberg
EV Hub, Port 11 (CCS2): booking 1440011 (10:00-11:00) and
booking 1440014 (11:00-12:00), so My Bookings shows real
data straight after login.

## Features

- Charging station listing with city filters for Lahore,
  Islamabad and Karachi
- Live port availability with connector type (CCS, Type 2,
  CHAdeMO), power in kW and price per kWh
- Signup, login, protected dashboard and logout with Supabase
  Auth
- Booking form: station, available port, date, start and end
  time, with Pakistan-time validation
- Overlap-safe booking: a PostgreSQL exclusion constraint
  rejects double booking on the same port, even under
  simultaneous requests
- My Bookings page showing only the logged-in customer's
  bookings
- Booking cancellation that keeps the record as history and
  frees the time slot
- Row Level Security so customers can only access their own
  bookings

## Tech stack

- **Frontend and API:** Next.js 16, TypeScript, Tailwind CSS
- **Database:** PostgreSQL on Supabase
- **Authentication:** Supabase Auth
- **Deployment:** Vercel

## Database design summary

Main tables: `cities`, `charging_stations`, `charging_ports`,
`tariffs` and `bookings`, plus `booking_audit` for status
history and benchmark tables `charging_sessions` and
`payments`. The schema is normalized to 3NF/BCNF: facts such
as city, connector type and price history are stored once and
reached through joins.

The key integrity rule is the exclusion constraint
`no_overlapping_active_bookings` (btree_gist): on the same
port, active booking time ranges must not overlap. Booking
creation runs in the PostgreSQL function `create_booking()`,
which takes the customer identity from the Auth session.

Measured results from the benchmark run (full detail in
[docs/ADB_EVIDENCE.md](docs/ADB_EVIDENCE.md)):

- 880,045 benchmark records; largest table (bookings) 300,006
  rows
- Indexed queries 20.7x, 97.7x and 80.3x faster than
  sequential scans
- 9 of 9 booking tests passed
- Concurrency test: 10 simultaneous bookings for one port and
  time produced exactly 1 success and 9 clean rejections

## Getting started

### 1. Get the code and install

Download or clone the project source code, open the project
folder, then install the dependencies:

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local` and fill in your Supabase
project values (Supabase dashboard > Project Settings > API):

```bash
cp .env.example .env.local
```

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

### 3. Set up the database

In the Supabase SQL Editor, run the scripts in this order:

1. `supabase/02_views_functions_triggers.sql` — views, cancel
   function, audit trigger and RLS policies
2. `supabase/03_benchmark_seed.sql` — benchmark tables and
   500,000+ generated records (optional for local testing;
   check your plan's size limit first)
3. `supabase/01_indexes.sql` — indexes and EXPLAIN ANALYZE
   checks
4. `supabase/04_booking_tests.sql` — the nine booking tests

The base tables (`cities`, `charging_stations`,
`charging_ports`, `tariffs`, `bookings`), the
`no_overlapping_active_bookings` exclusion constraint and
`create_booking()` are part of the project database setup.

### 4. Run the app

```bash
npm run dev
```

Open http://localhost:3000. The page `/api/test-db` confirms
the Supabase connection by listing the cities.

## Deployment on Vercel

1. Import this repository into Vercel (Add New > Project).
2. Add the two environment variables from `.env.example` in
   Project Settings > Environment Variables.
3. Deploy. Vercel builds the Next.js app and serves it on the
   production URL.
4. In Supabase, add the Vercel URL to Authentication > URL
   Configuration so auth redirects return to the live site.

Every push to the main branch then redeploys automatically.

## Testing

- `docs/TESTING.md` — the nine booking test cases with real
  results, the concurrency and ACID demos, and a step-by-step
  live test checklist for the deployed app.
- `docs/ADB_EVIDENCE.md` — normalization, indexes and query
  plans, views/functions/triggers, transactions, concurrency,
  and the fragmentation/replication discussion.

## Project structure

```text
app/
  page.tsx              Landing page
  stations/page.tsx     Station listing with city filters
  book/page.tsx         Booking form
  bookings/page.tsx     My Bookings with cancel
  dashboard/page.tsx    Protected customer dashboard
  login/, signup/       Authentication pages
  api/stations/         Station listing API
  api/bookings/         Create booking (POST), my bookings (GET)
  api/bookings/[id]/    Cancel booking
  api/test-db/          Database connection check
lib/supabase/           Browser and server Supabase clients
supabase/               SQL: indexes, views, seed, tests
docs/                   Testing and ADB evidence documents
```

## Team

- Muhammad Huzaifa Ashraf (03-134232-070)
- Saad Abdullah (03-134232-076)
- Wahaj Ahmed (03-134232-111)
