/**
 * After sign-in, link the login to its roster row (requirement A5).
 *
 * `claim` calls the database function claim_my_profile() (script 032), which
 * matches the verified email to exactly one unclaimed, non-demo profile. It
 * returns "linked", "claimed", "none" or "ambiguous". Only "ambiguous" changes
 * where the reader goes: to the dashboard, with a notice to ask their school
 * lead, since nothing was linked. Every other outcome continues to `next`.
 *
 * A failed call never breaks sign-in: before the API's schema cache has the
 * function it answers PGRST202, and a network error throws. Both are logged and
 * the reader continues to `next`, signed in but unlinked, as before 032.
 *
 * Kept free of the Supabase client so `npm test` can run it.
 */
export type ClaimOutcome = "linked" | "claimed" | "none" | "ambiguous";

export const ROSTER_AMBIGUOUS_PATH = "/dashboard?notice=roster-ambiguous";

type ClaimResult = {
  data: unknown;
  error: { message: string; code?: string } | null;
};

export async function destinationAfterClaim(
  claim: () => PromiseLike<ClaimResult>,
  next: string,
  log: (...args: unknown[]) => void = console.error
): Promise<string> {
  let result: ClaimResult;
  try {
    result = await claim();
  } catch (e) {
    log("[auth] claim_my_profile threw:", e instanceof Error ? e.message : e);
    return next;
  }

  if (result.error) {
    log("[auth] claim_my_profile failed:", result.error.code ?? "", result.error.message);
    return next;
  }

  if (result.data === "ambiguous") return ROSTER_AMBIGUOUS_PATH;
  if (result.data !== "linked" && result.data !== "claimed" && result.data !== "none") {
    log("[auth] claim_my_profile returned something unexpected:", result.data);
  }
  return next;
}
