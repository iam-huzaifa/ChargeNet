import type { User } from "@supabase/supabase-js";
import type { createClient } from "@/lib/supabase/server";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

// bookings.user_id references profiles.id, so every customer needs a
// profiles row before their first booking. This helper creates that row
// if it is missing. Existing rows are left untouched.
//
// The check is select-first: if the row already exists we return
// without writing. An upsert would still attempt an INSERT, which
// Row Level Security can reject even when the row is already there.
export async function ensureProfile(
  supabase: SupabaseServerClient,
  user: User
): Promise<boolean> {
  try {
    const { data: existing } = await supabase
      .from("profiles")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();

    if (existing) {
      return true;
    }

    const metadataName = user.user_metadata?.full_name;
    const fullName =
      typeof metadataName === "string" && metadataName.trim()
        ? metadataName.trim()
        : user.email?.split("@")[0] || "Customer";

    const { error } = await supabase.from("profiles").insert({
      id: user.id,
      full_name: fullName,
      role: "customer",
    });

    // 23505 = unique violation: the row appeared between the select
    // and the insert (for example the signup trigger created it).
    // The profile exists, which is all the booking needs.
    if (error?.code === "23505") {
      return true;
    }

    return !error;
  } catch {
    return false;
  }
}
