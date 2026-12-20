import { redirect } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { BookingsList } from "./bookings-list";

// Only signed-in customers can see their bookings. Logged-out
// visitors are sent to the login page first.
export default function MyBookingsPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-gray-50 px-6 py-10">
          <p className="mx-auto max-w-3xl text-gray-600">
            Loading your bookings...
          </p>
        </main>
      }
    >
      <BookingsContent />
    </Suspense>
  );
}

async function BookingsContent() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  return <BookingsList />;
}
