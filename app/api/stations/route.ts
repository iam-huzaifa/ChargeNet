
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("charging_stations")
    .select(`
      id,
      name,
      address,
      latitude,
      longitude,
      status,
      cities ( name ),
      charging_ports (
        id,
        connector_type,
        power_kw,
        status
      ),
      tariffs (
        price_per_kwh,
        valid_from,
        valid_until
      )
    `)
    .eq("status", "active")
    .order("name");

  if (error) {
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }

  return NextResponse.json({
    success: true,
    count: data.length,
    stations: data,
  });
}
