import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export async function updateSession(request: NextRequest) {
  // Auth redirects keyed on the REAL session state (SPEC 10 remediation):
  // supabase.auth.getUser() refreshes expired tokens (updating the cookies
  // below) and returns the user, so a stale/dead auth cookie can no longer
  // ping-pong between this proxy's bounce and the layout guard's redirect
  // (infinite reload loop when a session died with cookies present).
  // getUser() with no session short-circuits locally — no network call.

  let supabaseResponse = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabase = createServerClient(
    supabaseUrl!,
    supabaseKey!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    },
  );

  // IMPORTANT: do not run code between createServerClient and supabase.auth.getUser().
  // Calling getUser() here refreshes expired auth tokens and persists the new
  // ones in cookies, keeping the session alive on every request.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isPublicAuthRoute =
    pathname === "/login" || pathname === "/activate-account";
  const hasSession = user !== null;

  if (!isPublicAuthRoute && !hasSession) {
    return NextResponse.redirect(new URL("/login", request.nextUrl));
  }
  if (isPublicAuthRoute && hasSession) {
    return NextResponse.redirect(new URL("/", request.nextUrl));
  }

  return supabaseResponse
}
