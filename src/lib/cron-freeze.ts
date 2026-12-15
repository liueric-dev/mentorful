import { isAuthorizedCron } from "./cron-auth.ts";

/**
 * The daily freeze of each ended cycle's teacher count (D13, task 49), kept
 * apart from Next so it can be tested: the route
 * (`src/app/api/cron/freeze-cycle-counts/route.ts`) only wraps it.
 *
 * Only Vercel's scheduler may call it (isAuthorizedCron); the secret is checked
 * before anything else. `freeze` builds the call to
 * public.freeze_cycle_teacher_counts() (scripts/052) with the service key, or
 * returns null when the key isn't set. Only the number of cycles frozen is
 * logged.
 */
export type FreezeCall = () => PromiseLike<{
  data: unknown;
  error: { code?: string; message: string } | null;
}>;

export type CronOutcome = { status: number; body: Record<string, unknown> };

export async function runFreezeCron(
  authorization: string | null,
  secret: string | undefined,
  freeze: () => FreezeCall | null,
  log: Pick<Console, "log" | "error"> = console
): Promise<CronOutcome> {
  if (!isAuthorizedCron(authorization, secret)) {
    return { status: 401, body: { error: "unauthorized" } };
  }
  const call = freeze();
  if (!call) {
    log.error("[freeze-cycle-counts] missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    return { status: 500, body: { error: "misconfigured" } };
  }
  const { data, error } = await call();
  if (error) {
    log.error("[freeze-cycle-counts] failed:", error.code ?? "unknown");
    return { status: 500, body: { error: "freeze failed", code: error.code ?? null } };
  }
  const frozen = Number(data);
  log.log("[freeze-cycle-counts] frozen", frozen);
  return { status: 200, body: { ok: true, frozen } };
}
