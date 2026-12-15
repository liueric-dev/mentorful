/**
 * Pairing requests (requirement C3): a teacher proposes a pairing with a
 * colleague, it waits as `pending` until the school lead approves or rejects it.
 *
 * Decided Dec 2026 (task 16): a request goes into the school's ACTIVE cycle
 * (`status = 'active'`; if several, the newest by `starts_at`). With none, the
 * form says so and offers nothing.
 *
 * The database is the check (016/019/031/040's "teacher requests own pairing" and
 * "admin updates pairings"); these helpers only give readable messages first.
 *
 * Pure data and helpers only (the one import is pure too), so `npm test` can load it directly.
 * The allowed domains are passed in (CONCERN_DOMAINS from domains.ts).
 */

import { cycleHasEnded } from "./cycles.ts";

export type CycleRow = {
  id: string;
  status: string | null;
  starts_at: string | null;
  created_at?: string | null;
};

/**
 * The cycle a request goes into: the active one, or the newest active by
 * `starts_at` (a cycle with no start date sorts last, ties go to the newest
 * created). Null when no cycle is active.
 */
export function pickActiveCycle<T extends CycleRow>(cycles: readonly T[] | null | undefined): T | null {
  const active = (cycles ?? []).filter((c) => c.status === "active");
  if (active.length === 0) return null;
  const sorted = [...active].sort((a, b) => {
    const sa = a.starts_at ?? "";
    const sb = b.starts_at ?? "";
    if (sa !== sb) {
      if (!sa) return 1;
      if (!sb) return -1;
      return sa < sb ? 1 : -1;
    }
    const ca = a.created_at ?? "";
    const cb = b.created_at ?? "";
    return ca === cb ? 0 : ca < cb ? 1 : -1;
  });
  return sorted[0];
}

/** "They visit my classroom" (you host) or "I visit theirs" (you visit). */
export const DIRECTIONS = {
  host: "They visit my classroom",
  visit: "I visit theirs",
} as const;

export type Direction = keyof typeof DIRECTIONS;

export type PairingRequest = {
  host_id: string;
  visitor_id: string;
  domain: string;
  strategic_tag: string;
};

export const NO_ACTIVE_CYCLE =
  "Your school has no active cycle right now, so pairings can't be requested yet. Your school lead sets one up.";

/** Why a cycle that has ended takes no requests (C3, C13); the dashboard's empty visit card says the same. */
export function cycleEndedMessage(cycleName: string): string {
  return `${cycleName} has ended. Requests open when your school lead starts the next cycle.`;
}

/**
 * The refusal for a request into `cycle` on `today` (a UTC `YYYY-MM-DD`), or null when it may go in. Since task 46
 * a request can't go into the active cycle once its end date has passed (C13): status goes stale, so `active`
 * alone doesn't mean the cycle is running.
 */
export function requestCycleRefusal(
  cycle: { name?: string | null; ends_at: string | null; status?: string | null },
  today: string
): string | null {
  return cycleHasEnded(cycle, today) ? cycleEndedMessage(cycle.name || "This cycle") : null;
}

/**
 * The cycle a request (a suggestion, for a cycle that hasn't started) goes into on `today` (C3, C14; task 50): the
 * active cycle `pickActiveCycle` chooses, while it hasn't ended (C13); otherwise the earliest cycle starting after
 * today whose status is `upcoming` or `active`; otherwise null. So a lead who sets up the next cycle gets requests
 * without changing its status by hand. The database doesn't look at status (040's policy), so this is the rule.
 */
export function requestCycle<T extends CycleRow & { ends_at: string | null }>(
  cycles: readonly T[] | null | undefined,
  today: string
): T | null {
  const active = pickActiveCycle(cycles);
  if (active && !cycleHasEnded(active, today)) return active;
  const next = (cycles ?? [])
    .filter((c) => (c.status === "upcoming" || c.status === "active") && c.starts_at !== null && c.starts_at > today)
    .sort((a, b) => ((a.starts_at as string) < (b.starts_at as string) ? -1 : (a.starts_at as string) > (b.starts_at as string) ? 1 : 0));
  return next[0] ?? null;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * Checks the request form and works out who hosts and who visits. Only the
 * colleague, the direction, the domain and the tag come from the form; the
 * caller's own id comes from the server.
 */
export function validatePairingRequest(
  fields: { colleague_id?: unknown; direction?: unknown; domain?: unknown; strategic_tag?: unknown },
  ctx: { meId: string; domains: readonly string[] }
): { ok: true; value: PairingRequest } | { ok: false; error: string } {
  const colleague = str(fields.colleague_id);
  if (!colleague) return { ok: false, error: "Choose a colleague." };
  if (colleague === ctx.meId) return { ok: false, error: "Choose a colleague other than yourself." };

  const direction = str(fields.direction);
  if (direction !== "host" && direction !== "visit") {
    return { ok: false, error: "Choose who visits whose classroom." };
  }

  const domain = str(fields.domain);
  if (!domain) return { ok: false, error: "Choose a domain to work in." };
  if (!ctx.domains.includes(domain)) return { ok: false, error: "Choose one of the listed domains." };

  const tag = str(fields.strategic_tag);
  if (!tag) {
    return {
      ok: false,
      error: "Add a strategic tag. It starts as this cycle's priority; change it if the pairing is about something else.",
    };
  }

  return {
    ok: true,
    value: {
      host_id: direction === "host" ? ctx.meId : colleague,
      visitor_id: direction === "host" ? colleague : ctx.meId,
      domain,
      strategic_tag: tag,
    },
  };
}

/**
 * The message for a duplicate request (C4's unique key on cycle, host and
 * visitor), from the status of the pairing that already holds the key. A
 * rejected request keeps the key, so it can't be asked again that cycle.
 */
export function duplicateMessage(status: string | null | undefined): string {
  switch (status) {
    case "pending":
      return "You've already asked for this pairing this cycle. It's waiting for your school lead.";
    case "approved":
      return "You're already paired this way this cycle.";
    case "rejected":
      return "Your school lead didn't approve this pairing this cycle, so it can't be asked for again until the next cycle.";
    default:
      return "This pairing already exists this cycle.";
  }
}

/** How the dashboard labels a request that isn't approved yet. */
export function requestStatusLabel(status: string | null | undefined): string {
  if (status === "pending") return "Waiting for your school lead";
  if (status === "rejected") return "Not approved";
  if (status === "approved") return "Approved";
  return status ?? "";
}

/** True when a Supabase/PostgREST error is a row-level security refusal. */
export function isRlsRefusal(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42501" || /row-level security/i.test(error.message ?? "");
}

/**
 * Who a teacher may ask to pair with (requirements C11, D8; task 37): the
 * school's teachers, never yourself. School leads (role "admin") run the
 * program and are never paired; script 040's pairing policies enforce it.
 */
export function pairableColleagues<T extends { id: string; role?: string | null }>(
  people: readonly T[] | null | undefined,
  meId: string
): T[] {
  return (people ?? []).filter((p) => p.id !== meId && p.role === "teacher");
}

/** True when the viewer is a teacher, so may ask to be paired (leads aren't). */
export function canRequestPairing(role: string | null | undefined): boolean {
  return role === "teacher";
}
