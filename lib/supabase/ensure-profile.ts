import type { User } from "@supabase/supabase-js";
import type { createClient } from "@/lib/supabase/server";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

// bookings.user_id references profiles.id, so every customer needs a
// profiles row before their first booking. This helper creates that row
// if it is missing. Existing rows are left untouched.
export async function ensureProfile(
  supabase: SupabaseServerClient,
  user: User
): Promise<boolean> {
  try {
    const metadataName = user.user_metadata?.full_name;
    const fullName =
      typeof metadataName === "string" && metadataName.trim()
        ? metadataName.trim()
        : user.email?.split("@")[0] || "Customer";

    const { error } = await supabase.from("profiles").upsert(
      {
        id: user.id,
        full_name: fullName,
        role: "customer",
      },
      { onConflict: "id", ignoreDuplicates: true }
    );

    return !error;
  } catch {
    return false;
  }
}
