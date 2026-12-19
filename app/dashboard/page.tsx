
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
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

  return (
    <div className="mx-auto max-w-3xl rounded-xl border bg-white p-8">
      <h1 className="text-3xl font-bold">ChargeNet Dashboard</h1>

      <p className="mt-4 text-gray-600">
        Welcome, {user.user_metadata.full_name || user.email}!
      </p>

      <p className="mt-2 text-sm text-gray-500">
        {user.email}
      </p>

      <div className="mt-6">
        <LogoutButton />
      </div>
    </div>
  );
}
