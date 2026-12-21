import { redirect } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { BookForm } from "./book-form";

// Only signed-in customers can book. Logged-out visitors are sent
// to the login page before the booking form is shown.
export default function BookPage() {
  return (
    <Suspense fallback={<main className="p-10">Loading booking form...</main>}>
      <BookContent />
    </Suspense>
  );
}

async function BookContent() {
  const supabase = await createClient();

  // The proxy has already refreshed and validated the session for
  // this request, so a cookie-based session check is enough here.
  // A second network call (getUser) could fail transiently and
  // bounce a signed-in customer to /login. The booking API still
  // verifies the user with getUser() before creating anything.
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  return <BookForm />;
}
