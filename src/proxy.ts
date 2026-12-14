import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Keeps the Supabase session fresh (requirement O7). Next 16 calls this file's
 * `proxy` (what was middleware) before every matched request.
 *
 * Server components cannot write cookies, so when the hour-long access token
 * expires they can refresh it for the request but cannot save the new tokens
 * (src/lib/supabase/server.ts swallows that error). Here they can: getClaims()
 * refreshes an expired token, and setAll writes the new cookies both onto the
 * request, so the page rendered after this sees the fresh session, and onto the
 * response, so the browser keeps it.
 *
 * No redirects. Pages do their own sign-in checks; this only refreshes.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
          // Cache headers from @supabase/ssr, so a CDN never caches a response
          // that carries someone's session cookies.
          Object.entries(headers ?? {}).forEach(([key, value]) =>
            response.headers.set(key, value)
          );
        },
      },
    }
  );

  // Nothing may run between creating the client and this call: it is what
  // refreshes an expired session.
  await supabase.auth.getClaims();

  return response;
}

export const config = {
  matcher: [
    /*
     * Everything except static assets and /api/cron/*, which authenticates with
     * CRON_SECRET, not a session.
     */
    "/((?!_next/static|_next/image|api/cron|icon\\.png|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
