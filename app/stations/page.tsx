
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Station = {
  id: number;
  name: string;
  address: string;
  status: string;
  cities: {
    name: string;
  };
  charging_ports: {
    id: number;
    connector_type: string;
    power_kw: number;
    status: string;
  }[];
  tariffs: {
    price_per_kwh: number;
  }[];
};

export default function StationsPage() {
  const [stations, setStations] = useState<Station[]>([]);
  const [city, setCity] = useState("All");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadStations() {
      try {
        const response = await fetch("/api/stations");
        const result = await response.json();

        if (!response.ok || !result.success) {
          throw new Error(result.error || "Could not load stations");
        }

        setStations(result.stations);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Something went wrong"
        );
      } finally {
        setLoading(false);
      }
    }

    loadStations();
  }, []);

  const cities = [
    "All",
    ...Array.from(new Set(stations.map((s) => s.cities.name))),
  ];

  const filteredStations =
    city === "All"
      ? stations
      : stations.filter((station) => station.cities.name === city);

  if (loading) {
    return <main className="p-10">Loading charging stations...</main>;
  }

  if (error) {
    return <main className="p-10 text-red-600">{error}</main>;
  }

  return (
    <main className="min-h-screen bg-gray-50 px-6 py-10 md:px-12">
      <div className="mx-auto max-w-6xl">
        <h1 className="text-3xl font-bold text-gray-900">
          Find Charging Stations
        </h1>

        <p className="mt-2 text-gray-600">
          Discover EV charging stations across Pakistan.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          {cities.map((name) => (
            <button
              key={name}
              onClick={() => setCity(name)}
              className={`rounded-lg px-5 py-2 font-medium ${
                city === name
                  ? "bg-green-700 text-white"
                  : "border bg-white text-gray-700 hover:bg-gray-100"
              }`}
            >
              {name}
            </button>
          ))}
        </div>

        <p className="mt-6 text-sm text-gray-600">
          Showing {filteredStations.length} stations
        </p>

        <div className="mt-5 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filteredStations.map((station) => {
            const availablePorts = station.charging_ports.filter(
              (port) => port.status === "available"
            ).length;

            const price = station.tariffs[0]?.price_per_kwh;

            return (
              <div
                key={station.id}
                className="rounded-xl border bg-white p-6 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-lg font-bold text-gray-900">
                    {station.name}
                  </h2>

                  <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-800">
                    {station.status}
                  </span>
                </div>

                <p className="mt-2 text-sm text-gray-500">
                  {station.cities.name}
                </p>

                <p className="mt-3 text-sm text-gray-700">
                  {station.address}
                </p>

                <div className="mt-5 border-t pt-4">
                  <p className="text-sm text-gray-600">
                    Available ports:{" "}
                    <strong>{availablePorts}</strong> /{" "}
                    {station.charging_ports.length}
                  </p>

                  <div className="mt-3 space-y-2">
                    {station.charging_ports.map((port) => (
                      <div
                        key={port.id}
                        className="flex justify-between text-sm"
                      >
                        <span>
                          {port.connector_type} ({port.power_kw} kW)
                        </span>

                        <span className={
                          port.status === "available"
                            ? "text-green-700"
                            : "text-red-600"
                        }>
                          {port.status}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 border-t pt-4">
                    <p className="font-semibold text-gray-900">
                      Rs. {price ?? "Not available"} / kWh
                    </p>
                  </div>

                  <Link prefetch={false}
                    href={`/book?station=${station.id}`}
                    className={`mt-4 block rounded-lg px-5 py-3 text-center font-semibold text-white ${
                      availablePorts > 0
                        ? "bg-green-700"
                        : "bg-gray-400"
                    }`}
                  >
                    Book a Charger
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </main>
  );
}
