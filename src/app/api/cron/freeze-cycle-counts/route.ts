import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runFreezeCron } from "@/lib/cron-freeze";

/**
 * The daily freeze of each ended cycle's teacher count (D13, task 49), run by
 * Vercel cron (vercel.json, after the demo reset).
 *
 * Calls public.freeze_cycle_teacher_counts() (scripts/052), which records, for
 * every cycle that has ended (C13) and has no count yet, its school's number of
 * teachers, so a past cycle's shares don't drift as the roster grows. Only
 * Vercel's scheduler may call it (CRON_SECRET; see runFreezeCron). The function
 * is executable by service_role only, so the service key is needed here.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const out = await runFreezeCron(
    request.headers.get("authorization"),
    process.env.CRON_SECRET,
    () => {
      const admin = createAdminClient();
      return admin ? () => admin.rpc("freeze_cycle_teacher_counts") : null;
    }
  );
  return NextResponse.json(out.body, { status: out.status });
}
