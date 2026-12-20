
import { redirect } from "next/navigation";
import { Suspense } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ensureProfile } from "@/lib/supabase/ensure-profile";
import LogoutButton from "./logout-button";

export default function DashboardPage() {
  return (
    <main className="min-h-screen bg-gray-50 p-8">
      <Suspense fallback={<DashboardFallback />}>
        <DashboardContent />
      </Suspense>
    </main>
  );
}

function DashboardFallback() {
  return (
    <div className="mx-auto max-w-3xl rounded-xl border bg-white p-8">
      <p className="text-gray-600">Loading dashboard...</p>
    </div>
  );
}

async function DashboardContent() {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Create the customer's profiles row if it does not exist yet,
  // so their first booking passes the bookings.user_id foreign key.
  await ensureProfile(supabase, user);

  // Greet the customer by the name on their profile.
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();

  const metadataName = user.user_metadata?.full_name;
  const displayName =
    profile?.full_name?.trim() ||
    (typeof metadataName === "string" && metadataName.trim()
      ? metadataName.trim()
      : "") ||
    user.email?.split("@")[0] ||
    "Customer";

  return (
    <div className="mx-auto max-w-3xl rounded-xl border bg-white p-8">
      <h1 className="text-3xl font-bold">ChargeNet Dashboard</h1>

      <p className="mt-4 text-gray-600">Welcome, {displayName}!</p>

      <p className="mt-2 text-sm text-gray-500">
        {user.email}
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <Link
          href="/book"
          className="rounded-xl border bg-green-700 p-5 text-center font-semibold text-white"
        >
          Book a Charger
        </Link>
        <Link
          href="/bookings"
          className="rounded-xl border bg-white p-5 text-center font-semibold text-gray-800"
        >
          My Bookings
        </Link>
        <Link
          href="/stations"
          className="rounded-xl border bg-white p-5 text-center font-semibold text-gray-800"
        >
          Find Stations
        </Link>
      </div>

      <div className="mt-6">
        <LogoutButton />
      </div>
    </div>
  );
}
