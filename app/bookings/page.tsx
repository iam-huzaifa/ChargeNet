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

  // The proxy has already refreshed and validated the session for
  // this request, so a cookie-based session check is enough here.
  // A second network call (getUser) could fail transiently and
  // bounce a signed-in customer to /login. The bookings API still
  // verifies the user with getUser() before returning any data.
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  return <BookingsList />;
}
