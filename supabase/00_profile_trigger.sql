-- ============================================================
-- ChargeNet customer profile trigger
-- ============================================================
-- Run this FIRST, before 01_indexes.sql and
-- 02_views_functions_triggers.sql.
--
-- Why this is needed:
--   bookings.user_id is a foreign key to profiles(id). A new
--   customer who signs up gets an auth.users row, but no
--   profiles row. Without a profiles row, their first booking
--   fails the foreign key check.
--
-- This script fixes that in two ways:
--   1. A trigger creates the profiles row automatically when
--      a new user signs up.
--   2. A backfill creates profiles rows for users who already
--      signed up before this script was run.
--
-- The application also creates the profile row after login
-- (lib/supabase/ensure-profile.ts), so booking works even if
-- this script has not been run yet. Running both is safe:
-- every insert below uses ON CONFLICT DO NOTHING.
-- ============================================================

-- 1. Function that creates the profile for a new auth user ----
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      split_part(new.email, '@', 1),
      'Customer'
    ),
    'customer'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 2. Trigger on signup -----------------------------------------
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 3. Backfill profiles for existing users ----------------------
insert into public.profiles (id, full_name, role)
select
  u.id,
  coalesce(
    u.raw_user_meta_data ->> 'full_name',
    split_part(u.email, '@', 1),
    'Customer'
  ),
  'customer'
from auth.users u
on conflict (id) do nothing;

-- Quick check ----------------------------------------------------
select count(*) as profiles_rows from public.profiles;
