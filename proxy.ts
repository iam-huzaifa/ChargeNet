import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );

          supabaseResponse = NextResponse.next({
            request,
          });

          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Prefetch requests must never trigger a session refresh or a
  // redirect. Parallel prefetches racing a real navigation can
  // rotate the refresh token twice; the losing request then looks
  // logged out and bounces the customer to /login. The real
  // navigation is checked below, so prefetches pass straight
  // through.
  const headers = request.headers;
  const isPrefetch =
    headers.get("next-router-prefetch") === "1" ||
    (headers.get("purpose") ?? "").includes("prefetch") ||
    (headers.get("sec-purpose") ?? "").includes("prefetch");

  if (isPrefetch) {
    return supabaseResponse;
  }

  // Refresh the session the standard Supabase SSR way. getUser()
  // validates the access token with the Auth server and refreshes
  // it when needed, writing the new cookies via setAll above.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let signedIn = Boolean(user);

  if (!signedIn) {
    // A failed getUser() can be a transient network error or a
    // refresh race, not a real logout. Only treat the visitor as
    // logged out when there is no Supabase auth cookie at all, or
    // the cookie no longer holds a session.
    const hasAuthCookie = request.cookies
      .getAll()
      .some(
        (cookie) =>
          cookie.name.startsWith("sb-") &&
          cookie.name.includes("auth-token")
      );

    if (hasAuthCookie) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      signedIn = Boolean(session);
    }
  }

  // Booking and account pages need a signed-in customer. Send
  // logged-out visitors to the login page before the page renders.
  const path = request.nextUrl.pathname;
  const protectedPath =
    path === "/book" ||
    path.startsWith("/book/") ||
    path === "/bookings" ||
    path.startsWith("/bookings/") ||
    path === "/dashboard" ||
    path.startsWith("/dashboard/");

  if (!signedIn && protectedPath) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    const redirectResponse = NextResponse.redirect(loginUrl);
    // Keep any refreshed session cookies on the redirect.
    supabaseResponse.cookies
      .getAll()
      .forEach((cookie) => redirectResponse.cookies.set(cookie));
    return redirectResponse;
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
