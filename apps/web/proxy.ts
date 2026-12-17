import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// Refreshes the Supabase session cookie on every request. Authorization is NOT decided here:
// every protected page calls requireIdentity() (lib/auth.ts), which checks MFA, session and role.
// Sections switched off: changes to team, settings and catalog are made only by the owner through Claude; quiz and the
// duplicate assistant are not used. Both pages and their form posts are refused.
const OFF = /^\/(academy|assistente|team|studio)(\/|$)/;

export async function proxy(request: NextRequest) {
  if (OFF.test(request.nextUrl.pathname)) {
    return request.method === "GET" ? NextResponse.redirect(new URL("/", request.url)) : new NextResponse("Sezione non disponibile", { status: 404 });
  }
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
