# ChargeNet Testing

This document records the booking tests for ChargeNet. It has two
parts:

1. Database tests that were run on a local PostgreSQL replica of
   the ChargeNet database design.
2. A live test checklist for the deployed application, to run on
   the public Vercel link with the real Supabase database.

## Part 1: Database tests (local PostgreSQL replica)

The database tests were run on 20 December 2026 on a local
PostgreSQL 16 database built with the same design as the live
Supabase database: the same tables, the same
`no_overlapping_active_bookings` exclusion constraint (btree_gist,
same port, overlapping time range, active bookings only), and the
same `create_booking()` rules. A local replica was used so the
tests could run with hundreds of thousands of rows without
filling the live demo database.

In these tests, Customer A and Customer B are two different test
customers. All test bookings use future dates in February 2027.

| # | Test case | Expected result | Actual result | Status |
|---|---|---|---|---|
| 1 | A logged-in customer books an available port | Booking is created and a booking id is returned | `create_booking` returned booking id 571183 | PASS |
| 2 | Same port, overlapping time (10:30-11:30 against 10:00-11:00) | PostgreSQL rejects the booking | Error: conflicting key value violates exclusion constraint `no_overlapping_active_bookings` | PASS |
| 3 | Different port, same time | Booking is created; only the same port is blocked, not the whole station | `create_booking` returned booking id 571185 | PASS |
| 4 | Back-to-back booking on the same port (starts exactly when the previous booking ends) | Booking is created, because the range is [start, end) and the end time itself is free | `create_booking` returned booking id 571186 | PASS |
| 5 | Cancelled booking frees its time slot | After cancellation, another customer can book the same port and time | Cancellation returned `cancelled`; the same slot was booked again as booking id 571187 | PASS |
| 6 | Unauthenticated booking attempt (no customer) | The booking is rejected | Error: unauthenticated: a logged-in customer is required to create a booking | PASS |
| 7 | One customer tries to cancel or view another customer's booking | Cancellation is rejected and the booking does not appear in the other customer's list | Error: booking 571183 does not belong to this customer; Customer B's list contained 0 of Customer A's bookings | PASS |
| 8 | End time before start time | The booking is rejected | Error: end_time must be after start_time | PASS |
| 9 | Booking in the past | The booking is rejected | Error: past bookings are not allowed | PASS |

Result: **9 of 9 tests passed.**

The audit trigger also recorded the cancellation in Test 5:

```text
booking 571186: (new) -> confirmed
booking 571186: confirmed -> cancelled
```

### Concurrency test

Ten sessions ran `create_booking` at the same time for the same
port and the same time (port 4, 1 March 2027, 10:00-11:00 PKT),
each with a different customer.

- Successful bookings: **1** (booking id 571188)
- Rejected by the exclusion constraint: **9**
- Other errors: **0**
- Confirmed bookings for that port and time in the database: **1**

Result: **PASS.** Exactly one booking was created and the other
nine sessions received a clear error. No double booking was
stored, and no deadlock occurred.

### ACID test

A booking was inserted inside a transaction and then rolled back.
The booking count after the rollback was **0**, the same as
before, so a failed booking leaves no half-written data
(atomicity). The same booking was then inserted and committed;
the count after commit was **1** (booking id 571199), so
committed data stays saved (durability). Both transactions had
to pass the table checks and the exclusion constraint
(consistency), and the concurrency test above covers isolation.

### Running the same tests on Supabase

The file `supabase/04_booking_tests.sql` runs the same nine
checks against the live Supabase database. Before running it,
run `supabase/00_profile_trigger.sql` and
`supabase/02_views_functions_triggers.sql` once: bookings belong
to a customer through `bookings.user_id`, which references
`profiles(id)`, so each test customer needs a profiles row
(the trigger creates it at signup), and the bookings UPDATE
policy from script 02 is what lets a customer cancel their own
booking. Then open the Supabase SQL Editor, paste a real test
customer UUID from Authentication > Users into the script
where marked, and run it. Each test prints
a PASS or FAIL notice. Test bookings are cancelled at the end of
the script, so no active test booking is left behind; the
cancelled rows stay in the table as history, the same way real
cancelled bookings do.

### Live Supabase run (20 Dec 2026)

The same script was run against the real Supabase database on
20 December 2026, after scripts 00, 01 and 02 and with two
pre-confirmed demo customers. First-run results:

| # | Test case | Live result | Status |
|---|---|---|---|
| 1 | Customer A books an available port | Booking created, id 1 | PASS |
| 2 | Same port, overlapping time | Rejected by the exclusion constraint `no_overlapping_active_bookings` | PASS |
| 3 | Different port, same time | Booking created, id 3 | PASS |
| 4 | Back-to-back booking on the same port | Booking created, id 4 | PASS |
| 5 | Cancelled booking frees its time slot | Owner cancel failed with `permission denied for table bookings` | FAIL (first run) |
| 6 | Unauthenticated booking attempt | Rejected: User must be logged in | PASS |
| 7 | Customer B tries to cancel or view A's booking | Blocked with an error; B could not cancel A's booking | PASS |
| 8 | End time before start time | Rejected: End time must be after start time | PASS |
| 9 | Booking in the past | Rejected: Booking must start in the future | PASS |

Test 5 found a real setup gap. The bookings UPDATE policy
existed, but the `authenticated` role did not have the UPDATE
table grant, so PostgreSQL refused the cancel before the policy
was checked. A grant lets a role try an operation on a table;
the RLS policy then limits which rows it can touch. Both are
needed. Script 02 now adds the missing grants (section 7). The
cleanup step cancelled the test bookings (none were deleted),
and the audit trigger logged the test inserts and cancels.

### Re-run after the grant fix (20 December 2026)

The grants were applied live and the same test script was run
again. All 9 tests passed:

| # | Test case | Re-run result | Status |
|---|---|---|---|
| 1 | Customer A books an available port | Booking created, id 5 | PASS |
| 2 | Same port, overlapping time | Rejected by the exclusion constraint | PASS |
| 3 | Different port, same time | Booking created, id 7 | PASS |
| 4 | Back-to-back booking on the same port | Booking created, id 8 | PASS |
| 5 | Cancelled booking frees its time slot | Owner cancelled booking 8 and rebooked the same slot, new id 9 | PASS |
| 6 | Unauthenticated booking attempt | Rejected: User must be logged in | PASS |
| 7 | Customer B tries to cancel or view A's booking | Blocked by RLS: 0 rows updated, booking not visible | PASS |
| 8 | End time before start time | Rejected: End time must be after start time | PASS |
| 9 | Booking in the past | Rejected: Booking must start in the future | PASS |

The audit trigger recorded the exact sequence for Test 5:
booking 8 confirmed -> cancelled (the owner's cancel), then
booking 9 created for the same slot. Final state after both
runs: 7 test bookings, all cancelled, none deleted, and 14
audit rows.

### Live benchmark seed verification (20 December 2026)

After the test runs, the benchmark seed
(`supabase/03_benchmark_seed.sql`) was run on the live
Supabase database. It was executed in separate guarded steps
(bookings, sessions, payments, verification) after the web
SQL Editor resubmitted an earlier single run; the duplicate
data from that incident was removed first, keeping the 7
cancelled test bookings and their 14 audit rows.

Verified live counts after seeding:

| Table | Rows |
|---|---|
| bookings | 240,007 |
| booking_audit | 240,014 |
| charging_sessions | 200,000 |
| payments | 60,000 |
| **Generated total** | **740,021** |

Bookings by status: 216,000 completed and 24,007 cancelled
(24,000 seeded plus the 7 test bookings). The seeded history
runs from 1 January 2024 to 13 April 2026 (Pakistan time), so
all seeded bookings are in the past. The database measured
259 MB.

Query-plan checks on the seeded live database:

- One port's schedule for one week (port 1, 1–8 June 2025):
  Index Scan using `idx_bookings_start_time`, 168 rows,
  execution time 0.658 ms.
- One customer's latest 20 bookings: Index Scan using
  `idx_bookings_owner_start`, execution time 1.023 ms.

Both queries use index scans on the 240,007-row bookings
table; neither scans the whole table. Full benchmark detail
is in `docs/ADB_EVIDENCE.md`.

## Part 2: Live test checklist (deployed application)

Run these steps on the public live link after deployment. Use
two different email accounts, Customer A and Customer B.

1. **Signup:** Open the live link, go to Sign Up, and create
   Customer A. Expected: the account is created (confirm the
   email first if Supabase asks) and the dashboard opens. The
   customer's profile row is created automatically, so their
   first booking works straight away.
2. **Station listing:** Open Find Stations. Expected: stations
   from Lahore, Islamabad and Karachi are listed, the city
   filters work, and each card shows ports and price per kWh.
3. **Book a charger:** As Customer A, open Book a Charger, pick
   a station, an available port, tomorrow's date, and
   10:00-11:00. Submit. Expected: a success message shows the
   booking ID.
4. **My Bookings:** Open My Bookings. Expected: the new booking
   is listed with station name, connector type, date, time and
   status.
5. **Overlap rejection:** Book the same port again for
   10:30-11:30. Expected: an error says the port is already
   booked for this time. No second booking is created.
6. **Different port, same time:** Book a different port of the
   same station for 10:00-11:00. Expected: the booking succeeds.
7. **Back-to-back booking:** Book the first port for
   11:00-12:00. Expected: the booking succeeds.
8. **Cancel and rebook:** Cancel the 11:00-12:00 booking from
   My Bookings, then book the same port and time again.
   Expected: the cancelled booking stays listed with status
   cancelled, and the new booking succeeds.
9. **Invalid times:** Try end time before start time, then a
   time in the past. Expected: both are rejected with clear
   messages.
10. **Other customer's booking:** Log out, log in as Customer
    B, and open My Bookings. Expected: Customer A's bookings
    are not visible, and there is no way to cancel them.
11. **Logged-out protection:** Log out and open the booking
    page. Expected: booking requires login, and submitting
    while logged out is rejected.
12. **Logout:** Log out from the dashboard. Expected: the app
    returns to the login page and protected pages ask for
    login again.

If every step behaves as expected, the live application passes
the same nine booking rules that the database tests proved.

### Live application test results

The end-to-end run of this checklist on the public link
(https://chargenet-xi.vercel.app) with the demo accounts is
recorded here once it has been run. Results are added from
the real run only; nothing is filled in advance.
