"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Booking = {
  id: number;
  port_id: number | null;
  station_name: string | null;
  city: string | null;
  address: string | null;
  connector_type: string | null;
  power_kw: number | null;
  start_time: string;
  end_time: string;
  status: string;
};

const PKT = "Asia/Karachi";

function formatBookingTime(booking: Booking): string {
  const start = new Date(booking.start_time);
  const end = new Date(booking.end_time);
  const datePart = new Intl.DateTimeFormat("en-GB", {
    timeZone: PKT,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(start);
  const timeFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: PKT,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${datePart} · ${timeFmt.format(start)} – ${timeFmt.format(end)} PKT`;
}

function statusBadgeClass(status: string): string {
  const s = status.toLowerCase();
  if (s === "confirmed" || s === "active" || s === "pending") {
    return "bg-green-100 text-green-800";
  }
  if (s === "cancelled" || s === "canceled") {
    return "bg-red-100 text-red-700";
  }
  if (s === "completed") {
    return "bg-blue-100 text-blue-800";
  }
  return "bg-gray-100 text-gray-700";
}

export function BookingsList() {
  const router = useRouter();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [redirecting, setRedirecting] = useState(false);
  const [message, setMessage] = useState("");
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);

  const [now, setNow] = useState<number | null>(null);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/bookings");
      const result = await response.json();
      if (response.status === 401) {
        // Session expired: send the customer to the login page.
        setRedirecting(true);
        router.replace("/login");
        return;
      }
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Could not load bookings");
      }
      setBookings(result.bookings);
      setNow(Date.now());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load bookings"
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    let ignore = false;
    fetch("/api/bookings")
      .then(async (response) => {
        const result = await response.json();
        if (ignore) return;
        if (response.status === 401) {
          // Session expired: send the customer to the login page.
          setRedirecting(true);
          router.replace("/login");
          return;
        }
        if (!response.ok || !result.success) {
          throw new Error(result.error || "Could not load bookings");
        }
        setBookings(result.bookings);
        setNow(Date.now());
      })
      .catch((err) => {
        if (!ignore) {
          setError(
            err instanceof Error ? err.message : "Could not load bookings"
          );
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [router]);

  function canCancel(booking: Booking): boolean {
    const s = booking.status.toLowerCase();
    if (s === "cancelled" || s === "canceled" || s === "completed") {
      return false;
    }
    return now !== null && new Date(booking.start_time).getTime() > now;
  }

  async function handleCancel(booking: Booking) {
    setConfirmingId(null);
    setCancellingId(booking.id);
    setMessage("");
    setError("");
    try {
      const response = await fetch(`/api/bookings/${booking.id}`, {
        method: "POST",
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Could not cancel this booking.");
      }
      setBookings((prev) =>
        prev.map((b) =>
          b.id === booking.id ? { ...b, status: "cancelled" } : b
        )
      );
      setMessage(`Booking #${booking.id} cancelled successfully.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not cancel this booking."
      );
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <main className="min-h-screen bg-gray-50 px-6 py-10">
      <div className="mx-auto max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">My Bookings</h1>
            <p className="mt-2 text-gray-600">
              Your charging bookings, newest first.
            </p>
          </div>
          <Link prefetch={false}
            href="/book"
            className="rounded-lg bg-green-700 px-5 py-3 font-semibold text-white"
          >
            Book a Charger
          </Link>
        </div>

        {message && (
          <p className="mt-6 rounded-lg bg-green-50 p-3 text-sm text-green-800">
            {message}
          </p>
        )}

        {loading || redirecting ? (
          <p className="mt-10 text-gray-600">Loading your bookings...</p>
        ) : error ? (
          <div className="mt-8 rounded-xl border bg-white p-8 shadow-sm">
            <p className="text-red-700">{error}</p>
            <button
              onClick={loadBookings}
              className="mt-4 rounded-lg border bg-white px-5 py-3 font-semibold text-gray-700"
            >
              Try again
            </button>
          </div>
        ) : bookings.length === 0 ? (
          <div className="mt-8 rounded-xl border bg-white p-8 text-center shadow-sm">
            <h2 className="text-xl font-bold text-gray-900">
              No bookings yet
            </h2>
            <p className="mt-2 text-gray-600">
              Book your first charger and it will appear here.
            </p>
            <Link prefetch={false}
              href="/book"
              className="mt-5 inline-block rounded-lg bg-green-700 px-5 py-3 font-semibold text-white"
            >
              Book a Charger
            </Link>
          </div>
        ) : (
          <div className="mt-8 space-y-4">
            {bookings.map((booking) => (
              <div
                key={booking.id}
                className="rounded-xl border bg-white p-6 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-gray-900">
                      {booking.station_name ?? "Charging station"}
                    </h2>
                    <p className="mt-1 text-sm text-gray-500">
                      Booking ID: {booking.id}
                      {booking.city ? ` · ${booking.city}` : ""}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${statusBadgeClass(
                      booking.status
                    )}`}
                  >
                    {booking.status}
                  </span>
                </div>

                <div className="mt-4 space-y-1 text-sm text-gray-700">
                  <p>
                    {booking.connector_type ?? "Charging port"}
                    {booking.power_kw ? ` · ${booking.power_kw} kW` : ""}
                    {booking.port_id ? ` · Port ${booking.port_id}` : ""}
                  </p>
                  <p>{formatBookingTime(booking)}</p>
                  {booking.address && (
                    <p className="text-gray-500">{booking.address}</p>
                  )}
                </div>

                {canCancel(booking) &&
                  (confirmingId === booking.id ? (
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <p className="text-sm font-semibold text-gray-900">
                        Cancel this booking?
                      </p>
                      <button
                        onClick={() => handleCancel(booking)}
                        disabled={cancellingId === booking.id}
                        className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {cancellingId === booking.id
                          ? "Cancelling..."
                          : "Yes, cancel"}
                      </button>
                      <button
                        onClick={() => setConfirmingId(null)}
                        disabled={cancellingId === booking.id}
                        className="rounded-lg border bg-white px-4 py-2 text-sm font-semibold text-gray-700 disabled:opacity-50"
                      >
                        Keep booking
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmingId(booking.id)}
                      disabled={cancellingId === booking.id}
                      className="mt-4 rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50"
                    >
                      {cancellingId === booking.id
                        ? "Cancelling..."
                        : "Cancel booking"}
                    </button>
                  ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
