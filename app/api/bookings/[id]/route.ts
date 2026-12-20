import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const OWNER_COLUMNS = ["customer_id", "user_id", "profile_id"] as const;

async function cancelBooking(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const bookingId = Number(id);

    if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
      return NextResponse.json(
        { success: false, error: "Invalid booking ID." },
        { status: 400 }
      );
    }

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

    const { data: booking, error: fetchError } = await supabase
      .from("bookings")
      .select("*")
      .eq("id", bookingId)
      .maybeSingle();

    if (fetchError) {
      return NextResponse.json(
        { success: false, error: fetchError.message },
        { status: 500 }
      );
    }

    // Ownership is checked against the signed-in user. A booking owned by
    // someone else is reported as not found so nothing is leaked.
    const ownerColumn = OWNER_COLUMNS.find(
      (column) => booking && column in booking
    );
    const ownerId = ownerColumn
      ? (booking as Record<string, unknown>)[ownerColumn]
      : null;

    if (!booking || ownerId !== user.id) {
      return NextResponse.json(
        { success: false, error: "Booking not found." },
        { status: 404 }
      );
    }

    const status = String(booking.status ?? "").toLowerCase();
    const startTime = new Date(booking.start_time as string).getTime();

    if (
      status === "cancelled" ||
      status === "canceled" ||
      status === "completed" ||
      startTime <= Date.now()
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "This booking can no longer be cancelled.",
        },
        { status: 400 }
      );
    }

    // The record is kept for history: only the status changes.
    const { data: updated, error: updateError } = await supabase
      .from("bookings")
      .update({ status: "cancelled" })
      .eq("id", bookingId)
      .eq(ownerColumn as string, user.id)
      .select("id, status")
      .maybeSingle();

    if (updateError) {
      return NextResponse.json(
        { success: false, error: updateError.message },
        { status: 500 }
      );
    }

    if (!updated) {
      return NextResponse.json(
        { success: false, error: "Booking not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Booking cancelled successfully.",
      booking: { id: updated.id, status: updated.status },
    });
  } catch (error) {
    console.error("Cancel booking error:", error);
    return NextResponse.json(
      { success: false, error: "Something went wrong." },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return cancelBooking(request, context);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return cancelBooking(request, context);
}
