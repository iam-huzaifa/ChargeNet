
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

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
