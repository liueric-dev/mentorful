import { createClient } from "@supabase/supabase-js";

/**
 * The service-role client: the one place the app reads SUPABASE_SERVICE_ROLE_KEY (O3).
 *
 * It bypasses every RLS policy. Use it only where a policy cannot do the job.
 * Its remaining users: two demo-only (O3, O8), minting demo sign-ins
 * (`src/app/demo/actions.ts`) and the nightly demo reset
 * (`src/app/api/cron/reset-demo/route.ts`); and the daily freeze of ended
 * cycles' teacher counts (`src/app/api/cron/freeze-cycle-counts/route.ts`, D13),
 * which calls one service_role-only function and reads nothing. The report no longer uses it: it
 * reads totals through `culture_scan_aggregate` on the session (P6). Never in a
 * page's data reads, and never from client code. The key is deliberately not NEXT_PUBLIC_, so Next never
 * inlines it into a browser bundle; the guard below is a second line of defence.
 *
 * Returns null when the URL or key is missing, so each caller can fail in its
 * own way (the demo shows a notice, the reset route an error).
 */

if (typeof window !== "undefined") {
  throw new Error(
    "src/lib/supabase/admin.ts was imported in the browser. It holds the Supabase " +
      "service key and must only be used from server code."
  );
}

export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
