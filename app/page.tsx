import Link from "next/link";

const cities = [
  {
    name: "Lahore",
    detail: "Charging stations across the city, from Gulberg to DHA.",
  },
  {
    name: "Islamabad",
    detail: "Stations in the capital's main commercial sectors.",
  },
  {
    name: "Karachi",
    detail: "Ports near Clifton, PECHS and Shahrah-e-Faisal.",
  },
];

const steps = [
  {
    title: "Find a station",
    detail:
      "Browse charging stations by city and see which ports are available right now, with connector type, power and price per kWh.",
  },
  {
    title: "Book your slot",
    detail:
      "Pick a port, date and time. PostgreSQL checks the slot inside the booking transaction, so the same port can never be double booked.",
  },
  {
    title: "Manage your bookings",
    detail:
      "See all your bookings in one place and cancel a future booking any time. Cancelled bookings stay in your history and free the slot for others.",
  },
];

const features = [
  {
    title: "Real port availability",
    detail:
      "Every station card shows live port status from the database: available, charging or unavailable, with CCS, Type 2 and CHAdeMO connectors.",
  },
  {
    title: "Overlap-safe booking",
    detail:
      "A PostgreSQL exclusion constraint rejects overlapping bookings on the same port, even when two customers submit at the same moment.",
  },
  {
    title: "Your bookings, protected",
    detail:
      "Bookings are tied to your account with Supabase Auth and Row Level Security. Nobody else can view or cancel your booking.",
  },
];

export default function Home() {
  return (
    <main className="min-h-screen bg-gray-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="text-xl font-bold text-green-800">
            ChargeNet
          </Link>
          <nav className="flex items-center gap-2 text-sm font-medium sm:gap-4">
            <Link href="/stations" className="text-gray-700 hover:text-green-800">
              Stations
            </Link>
            <Link href="/book" className="text-gray-700 hover:text-green-800">
              Book
            </Link>
            <Link href="/bookings" className="text-gray-700 hover:text-green-800">
              My Bookings
            </Link>
            <Link
              href="/login"
              className="rounded-lg bg-green-700 px-4 py-2 font-semibold text-white hover:bg-green-800"
            >
              Login
            </Link>
          </nav>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-6 py-16 text-center sm:py-20">
        <p className="text-sm font-semibold uppercase tracking-wide text-green-700">
          EV charging across Pakistan
        </p>
        <h1 className="mx-auto mt-4 max-w-3xl text-4xl font-bold text-gray-900 sm:text-5xl">
          Find and book EV charging, without the guesswork
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-gray-600">
          ChargeNet shows charging stations in Lahore, Islamabad and
          Karachi with real port availability, and lets you reserve a
          port for the exact time you need it.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/stations"
            className="rounded-lg bg-green-700 px-6 py-3 font-semibold text-white hover:bg-green-800"
          >
            Find Stations
          </Link>
          <Link
            href="/book"
            className="rounded-lg bg-green-700 px-6 py-3 font-semibold text-white hover:bg-green-800"
          >
            Book a Charger
          </Link>
          <Link
            href="/signup"
            className="rounded-lg border border-green-700 bg-white px-6 py-3 font-semibold text-green-800 hover:bg-green-50"
          >
            Create account
          </Link>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-16">
        <h2 className="text-2xl font-bold text-gray-900">How it works</h2>
        <div className="mt-6 grid gap-6 md:grid-cols-3">
          {steps.map((step, index) => (
            <div
              key={step.title}
              className="rounded-xl border bg-white p-6 shadow-sm"
            >
              <p className="text-sm font-semibold text-green-700">
                Step {index + 1}
              </p>
              <h3 className="mt-2 text-lg font-bold text-gray-900">
                {step.title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-gray-600">
                {step.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-16">
        <h2 className="text-2xl font-bold text-gray-900">Cities covered</h2>
        <div className="mt-6 grid gap-6 md:grid-cols-3">
          {cities.map((city) => (
            <div
              key={city.name}
              className="rounded-xl border bg-white p-6 shadow-sm"
            >
              <h3 className="text-lg font-bold text-gray-900">{city.name}</h3>
              <p className="mt-2 text-sm leading-6 text-gray-600">
                {city.detail}
              </p>
              <Link
                href="/stations"
                className="mt-4 inline-block text-sm font-semibold text-green-700 hover:text-green-800"
              >
                View stations
              </Link>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-16">
        <h2 className="text-2xl font-bold text-gray-900">
          Built on a real database
        </h2>
        <div className="mt-6 grid gap-6 md:grid-cols-3">
          {features.map((feature) => (
            <div
              key={feature.title}
              className="rounded-xl border bg-white p-6 shadow-sm"
            >
              <h3 className="text-lg font-bold text-gray-900">
                {feature.title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-gray-600">
                {feature.detail}
              </p>
            </div>
          ))}
        </div>
        <div className="mt-6 rounded-xl border border-green-200 bg-green-50 p-6">
          <p className="text-sm leading-6 text-green-900">
            Advanced Database highlights: the booking engine was tested
            with <strong>880,045 benchmark records</strong>, indexed
            queries up to <strong>98x faster</strong>, and a concurrency
            test where exactly <strong>1 of 10</strong> simultaneous
            bookings for the same port succeeded.{" "}
            <a
              href="https://github.com/iam-huzaifa/ChargeNet/blob/main/docs/ADB_EVIDENCE.md"
              className="font-semibold text-green-800 underline hover:text-green-900"
            >
              Read the database evidence
            </a>
            .
          </p>
        </div>
      </section>

      <footer className="border-t bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-6 py-6 text-sm text-gray-500 sm:flex-row">
          <p>
            <span className="font-bold text-green-800">ChargeNet</span> —
            EV charging station discovery and booking
          </p>
          <p>Advanced Database Semester Project — Bahria University</p>
        </div>
      </footer>
    </main>
  );
}
