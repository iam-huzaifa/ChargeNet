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

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  return <BookForm />;
}
