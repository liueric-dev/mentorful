import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAuthorizedCron } from "@/lib/cron-auth";

/**
 * The nightly demo reset (M4), run by Vercel cron (vercel.json).
 *
 * Calls public.reset_demo() (scripts/021_demo_reset.sql, widened by 035), which
 * puts the demo school back to its seed state in one transaction: cycles,
 * pairings and logs rebuilt from a snapshot, roster rows a visitor added
 * deleted and roles put back, the demo accounts' profile edits undone, invites
 * and real survey answers removed. It is a daily write, which also keeps the free
 * Supabase project from pausing (O6).
 *
 * Only Vercel's scheduler may call it: see isAuthorizedCron. The function is
 * executable by service_role only, so the service key is needed here.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  if (!admin) {
    console.error("[reset-demo] missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    return NextResponse.json({ error: "misconfigured" }, { status: 500 });
  }

  const { data, error } = await admin.rpc("reset_demo");
  if (error) {
    console.error("[reset-demo] failed:", error.code, error.message);
    return NextResponse.json({ error: "reset failed", code: error.code }, { status: 500 });
  }

  console.log("[reset-demo]", JSON.stringify(data));
  return NextResponse.json({ ok: true, result: data });
}
