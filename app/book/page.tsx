"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

type Port = {
  id: number;
  connector_type: string;
  power_kw: number;
  status: string;
};

type Station = {
  id: number;
  name: string;
  address: string;
  status: string;
  cities: { name: string };
  charging_ports: Port[];
  tariffs: { price_per_kwh: number }[];
};

const PKT = "Asia/Karachi";

function todayInPKT(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PKT,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addMinutesToTime(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  if (total >= 24 * 60) return "23:59";
  const hh = String(Math.floor(total / 60)).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function nextHourInPKT(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: PKT,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "9");
  const next = (hour + 1) % 24;
  return `${String(next).padStart(2, "0")}:00`;
}

function formatTime12h(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function formatDateNice(date: string): string {
  const d = new Date(`${date}T00:00:00+05:00`);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: PKT,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

function friendlyError(status: number, message: string): string {
  const lower = message.toLowerCase();
  if (status === 401 || lower.includes("log in")) {
    return "Please log in first to book a charger.";
  }
  if (
    lower.includes("overlap") ||
    lower.includes("exclusion") ||
    lower.includes("already") ||
    lower.includes("conflict") ||
    lower.includes("no_overlapping")
  ) {
    return "That port is already booked for this time. Please choose another time or port.";
  }
  if (lower.includes("past")) {
    return "Booking time must be in the future.";
  }
  if (lower.includes("end") && lower.includes("start")) {
    return "End time must be after start time.";
  }
  return message || "Something went wrong. Please try again.";
}

function BookForm() {
  const searchParams = useSearchParams();
  const presetStation = searchParams.get("station");
  const presetPort = searchParams.get("port");

  const [stations, setStations] = useState<Station[]>([]);
  const [loadingStations, setLoadingStations] = useState(true);
  const [stationId, setStationId] = useState<number | "">("");
  const [portId, setPortId] = useState<number | "">("");
  const [date, setDate] = useState(todayInPKT());
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("11:00");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);
  const [bookingId, setBookingId] = useState<string | number | null>(null);

  useEffect(() => {
    async function loadStations() {
      try {
        const response = await fetch("/api/stations");
        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(result.error || "Could not load stations");
        }
        const list: Station[] = result.stations;
        setStations(list);

        const wantedStation = presetStation ? Number(presetStation) : NaN;
        const station = list.find((s) => s.id === wantedStation) ?? list[0];
        if (station) {
          setStationId(station.id);
          const available = station.charging_ports.filter(
            (p) => p.status === "available"
          );
          const wantedPort = presetPort ? Number(presetPort) : NaN;
          const port =
            available.find((p) => p.id === wantedPort) ?? available[0];
          if (port) setPortId(port.id);
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not load stations"
        );
      } finally {
        setLoadingStations(false);
      }
    }
    loadStations();
    // Preset params are read once on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedStation = useMemo(
    () => stations.find((s) => s.id === stationId),
    [stations, stationId]
  );

  const availablePorts = useMemo(
    () =>
      (selectedStation?.charging_ports ?? []).filter(
        (p) => p.status === "available"
      ),
    [selectedStation]
  );

  const selectedPort = availablePorts.find((p) => p.id === portId);
  const price = selectedStation?.tariffs?.[0]?.price_per_kwh;

  function handleStationChange(id: number) {
    setStationId(id);
    const station = stations.find((s) => s.id === id);
    const firstAvailable = station?.charging_ports.find(
      (p) => p.status === "available"
    );
    setPortId(firstAvailable ? firstAvailable.id : "");
    setError("");
  }

  function validate(): string {
    if (!stationId) return "Please select a charging station.";
    if (!portId) return "Please select an available charging port.";
    if (!date) return "Please select a booking date.";
    if (!startTime || !endTime) return "Please select start and end times.";

    const start = new Date(`${date}T${startTime}:00+05:00`);
    const end = new Date(`${date}T${endTime}:00+05:00`);
    if (end <= start) return "End time must be after start time.";
    if (start.getTime() <= Date.now()) {
      return "Booking time must be in the future.";
    }
    return "";
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNeedsLogin(false);

    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          port_id: portId,
          start_time: `${date}T${startTime}:00+05:00`,
          end_time: `${date}T${endTime}:00+05:00`,
        }),
      });
      const result = await response.json();

      if (!response.ok || !result.success) {
        if (response.status === 401) setNeedsLogin(true);
        setError(friendlyError(response.status, result.error ?? ""));
        return;
      }

      setBookingId(result.booking_id);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function bookAnother() {
    setBookingId(null);
    setError("");
    const start = nextHourInPKT();
    setDate(todayInPKT());
    setStartTime(start);
    setEndTime(addMinutesToTime(start, 60));
  }

  if (loadingStations) {
    return <main className="p-10">Loading booking form...</main>;
  }

  return (
    <main className="min-h-screen bg-gray-50 px-6 py-10">
      <div className="mx-auto max-w-2xl">
        <h1 className="text-3xl font-bold text-gray-900">Book a Charger</h1>
        <p className="mt-2 text-gray-600">
          Choose a station and port, then pick your charging time.
        </p>

        {bookingId !== null ? (
          <div className="mt-8 rounded-xl border border-green-200 bg-white p-8 shadow-sm">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-green-100 text-2xl text-green-700">
              ✓
            </div>
            <h2 className="mt-4 text-2xl font-bold text-gray-900">
              Booking confirmed!
            </h2>
            <p className="mt-2 text-gray-600">
              Your booking ID is{" "}
              <strong className="text-gray-900">{bookingId}</strong>.
            </p>
            {selectedStation && selectedPort && (
              <p className="mt-2 text-sm text-gray-600">
                {selectedStation.name} ({selectedStation.cities.name}) · Port{" "}
                {selectedPort.id} — {selectedPort.connector_type} ·{" "}
                {formatDateNice(date)} · {formatTime12h(startTime)} –{" "}
                {formatTime12h(endTime)} PKT
              </p>
            )}
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/bookings"
                className="rounded-lg bg-green-700 px-5 py-3 font-semibold text-white"
              >
                View My Bookings
              </Link>
              <button
                onClick={bookAnother}
                className="rounded-lg border bg-white px-5 py-3 font-semibold text-gray-700"
              >
                Book another
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="mt-8 space-y-5 rounded-xl border bg-white p-8 shadow-sm"
          >
            <div>
              <label className="mb-1 block text-sm font-medium">
                Charging station
              </label>
              <select
                value={stationId}
                onChange={(e) => handleStationChange(Number(e.target.value))}
                className="w-full rounded-lg border bg-white p-3 text-gray-900"
                required
              >
                <option value="" disabled>
                  Select a station
                </option>
                {stations.map((station) => (
                  <option key={station.id} value={station.id}>
                    {station.name} — {station.cities.name}
                  </option>
                ))}
              </select>
              {selectedStation && (
                <p className="mt-1 text-sm text-gray-500">
                  {selectedStation.address}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Charging port
              </label>
              {availablePorts.length === 0 ? (
                <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                  No ports are available at this station right now. Please
                  choose another station.
                </p>
              ) : (
                <select
                  value={portId}
                  onChange={(e) => setPortId(Number(e.target.value))}
                  className="w-full rounded-lg border bg-white p-3 text-gray-900"
                  required
                >
                  <option value="" disabled>
                    Select a port
                  </option>
                  {availablePorts.map((port) => (
                    <option key={port.id} value={port.id}>
                      Port {port.id} — {port.connector_type} · {port.power_kw}{" "}
                      kW
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">Date</label>
              <input
                type="date"
                value={date}
                min={todayInPKT()}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border bg-white p-3 text-gray-900"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-1 block text-sm font-medium">
                  Start time
                </label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full rounded-lg border bg-white p-3 text-gray-900"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium">
                  End time
                </label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full rounded-lg border bg-white p-3 text-gray-900"
                  required
                />
              </div>
            </div>

            <div>
              <p className="mb-2 text-sm font-medium">Quick duration</p>
              <div className="flex flex-wrap gap-2">
                {[
                  { label: "30 min", minutes: 30 },
                  { label: "1 hour", minutes: 60 },
                  { label: "2 hours", minutes: 120 },
                ].map((option) => (
                  <button
                    key={option.minutes}
                    type="button"
                    onClick={() =>
                      setEndTime(addMinutesToTime(startTime, option.minutes))
                    }
                    className="rounded-lg border bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {selectedStation && selectedPort && date && (
              <div className="rounded-lg bg-gray-50 p-4 text-sm text-gray-700">
                <p>
                  <strong>{selectedStation.name}</strong> (
                  {selectedStation.cities.name}) · Port {selectedPort.id} —{" "}
                  {selectedPort.connector_type} · {selectedPort.power_kw} kW
                </p>
                <p className="mt-1">
                  {formatDateNice(date)} · {formatTime12h(startTime)} –{" "}
                  {formatTime12h(endTime)} PKT
                  {price !== undefined && ` · Rs. ${price} / kWh`}
                </p>
              </div>
            )}

            {error && (
              <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                <p>{error}</p>
                {needsLogin && (
                  <Link
                    href="/login"
                    className="mt-2 inline-block rounded-lg bg-green-700 px-4 py-2 font-semibold text-white"
                  >
                    Login
                  </Link>
                )}
              </div>
            )}

            <button
              disabled={submitting || availablePorts.length === 0}
              className="w-full rounded-lg bg-green-700 p-3 font-semibold text-white disabled:opacity-50"
            >
              {submitting ? "Booking..." : "Confirm Booking"}
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-sm text-gray-600">
          <Link href="/stations" className="font-semibold text-green-700">
            Browse stations
          </Link>{" "}
          ·{" "}
          <Link href="/bookings" className="font-semibold text-green-700">
            My Bookings
          </Link>
        </p>
      </div>
    </main>
  );
}

export default function BookPage() {
  return (
    <Suspense fallback={<main className="p-10">Loading booking form...</main>}>
      <BookForm />
    </Suspense>
  );
}
