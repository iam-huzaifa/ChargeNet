
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ensureProfile } from "@/lib/supabase/ensure-profile";

type BookingRow = Record<string, unknown>;

function firstObject(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) {
    return (value[0] as Record<string, unknown>) ?? null;
  }
  if (value && typeof value === "object") {
    return value as Record<string, unknown>;
  }
  return null;
}

function normalizeBooking(row: BookingRow) {
  const port = firstObject(row.charging_ports);
  const station = port ? firstObject(port.charging_stations) : null;
  const city = station ? firstObject(station.cities) : null;

  return {
    id: row.id,
    port_id: row.port_id ?? port?.id ?? null,
    station_name: (station?.name as string) ?? null,
    city: (city?.name as string) ?? null,
    address: (station?.address as string) ?? null,
    connector_type: (port?.connector_type as string) ?? null,
    power_kw: (port?.power_kw as number) ?? null,
    start_time: row.start_time,
    end_time: row.end_time,
    status: row.status,
  };
}

export async function GET() {
  try {
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "Please log in first." },
        { status: 401 }
      );
    }

    // bookings.user_id is the verified owner column. Only the signed-in
    // customer's own bookings are returned.
    const joined = await supabase
      .from("bookings")
      .select(
        `id, port_id, start_time, end_time, status,
         charging_ports (
           connector_type, power_kw,
           charging_stations ( name, address, cities ( name ) )
         )`
      )
      .eq("user_id", user.id)
      .order("start_time", { ascending: false });

    if (!joined.error) {
      return NextResponse.json({
        success: true,
        bookings: (joined.data as BookingRow[]).map(normalizeBooking),
      });
    }

    // The join failed: fall back to a plain query and enrich
    // port/station details with a second query.
    const plain = await supabase
      .from("bookings")
      .select("*")
      .eq("user_id", user.id)
      .order("start_time", { ascending: false });

    if (plain.error) {
      return NextResponse.json(
        { success: false, error: plain.error.message },
        { status: 500 }
      );
    }

    const rows = plain.data as BookingRow[];
    const portIds = Array.from(
      new Set(rows.map((r) => r.port_id).filter((v) => v != null))
    );

    if (portIds.length > 0) {
      const ports = await supabase
        .from("charging_ports")
        .select(
          "id, connector_type, power_kw, charging_stations ( name, address, cities ( name ) )"
        )
        .in("id", portIds);

      if (!ports.error) {
        const byId = new Map(
          (ports.data as BookingRow[]).map((port) => [port.id, port])
        );
        for (const row of rows) {
          row.charging_ports = byId.get(row.port_id as number) ?? null;
        }
      }
    }

    return NextResponse.json({
      success: true,
      bookings: rows.map(normalizeBooking),
    });

  } catch (error) {
    console.error("Bookings GET error:", error);
    return NextResponse.json(
      { success: false, error: "Something went wrong." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    // Check whether the user is logged in
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "Please log in first." },
        { status: 401 }
      );
    }

    const body = await request.json();

    const portId = Number(body.port_id);
    const startTime = body.start_time;
    const endTime = body.end_time;

    if (
      !Number.isSafeInteger(portId) ||
      portId <= 0 ||
      !startTime ||
      !endTime
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid booking details." },
        { status: 400 }
      );
    }

    // bookings.user_id references profiles.id, so make sure the
    // customer's profile row exists before creating the booking.
    const profileReady = await ensureProfile(supabase, user);

    if (!profileReady) {
      return NextResponse.json(
        {
          success: false,
          error: "Could not prepare your customer profile. Please try again.",
        },
        { status: 500 }
      );
    }

    // Ask PostgreSQL to create the booking
    const { data, error } = await supabase.rpc("create_booking", {
      p_port_id: portId,
      p_start_time: startTime,
      p_end_time: endTime,
    });

    if (error) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Booking created successfully!",
      booking_id: data,
    });

  } catch (error) {
    console.error("Booking API error:", error);

    return NextResponse.json(
      { success: false, error: "Something went wrong." },
      { status: 500 }
    );
  }
}
