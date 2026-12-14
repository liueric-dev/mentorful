import { createClient } from "@supabase/supabase-js";

/**
 * The service-role client: the one place the app reads SUPABASE_SERVICE_ROLE_KEY (O3).
 *
 * It bypasses every RLS policy. Use it only where a policy cannot do the job:
 * the report engine's aggregates (`src/lib/report/data.ts`) and minting demo
 * sign-ins (`src/app/demo/actions.ts`). Never in a page's data reads, and never
 * from client code. The key is deliberately not NEXT_PUBLIC_, so Next never
 * inlines it into a browser bundle; the guard below is a second line of defence.
 *
 * Returns null when the URL or key is missing, so each caller can fail in its
 * own way (the report shows a "misconfigured" state, the demo a notice).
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
