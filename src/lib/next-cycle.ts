/**
 * The teacher's line about the next cycle (C14, task 50): shown on the dashboard while requestCycle() is a cycle
 * that hasn't started. "**Spring 2026 starts Jan 12.** You'd like to visit Owen Perez and host Hana Sato. Your
 * school lead makes the pairs." No status anywhere: a suggestion is a wish the lead weighs, not a request that
 * waits (decided 2026-12-15). Pure, so `npm test` covers it.
 */

import { leadDate } from "./lead-tabs.ts";

export type SuggestionPairing = {
  id: string;
  host_id: string | null;
  visitor_id: string | null;
  cycle_id: string | null;
  status: string | null;
  requested_by: string | null;
  created_at: string | null;
};

export type MySuggestions<T extends SuggestionPairing> = { visit: T | null; host: T | null };

const newestFirst = (a: SuggestionPairing, b: SuggestionPairing) =>
  (b.created_at ?? "") < (a.created_at ?? "") ? -1 : (b.created_at ?? "") > (a.created_at ?? "") ? 1 : 0;

/**
 * The teacher's own suggestions for the cycle, one per role: those they made (`requested_by`), pending or since
 * paired (a dismissed one drops out), the newest for each role. suggest_pairing() (053) keeps one pending per role;
 * rows made before it (or an approved one beside a newer suggestion) leave more, so the newest wins.
 */
export function mySuggestions<T extends SuggestionPairing>(
  pairings: readonly T[],
  meId: string,
  cycleId: string,
): MySuggestions<T> {
  const mine = pairings
    .filter((p) => p.cycle_id === cycleId && p.requested_by === meId && (p.status === "pending" || p.status === "approved"))
    .sort(newestFirst);
  return {
    visit: mine.find((p) => p.visitor_id === meId) ?? null,
    host: mine.find((p) => p.host_id === meId) ?? null,
  };
}

/** The line's two parts: the bold lead-in and the rest. */
export function nextCycleSentence(input: {
  cycleName: string;
  startsAt: string | null;
  today: string;
  visit: string | null;
  host: string | null;
}): { lead: string; rest: string } {
  const starts = leadDate(input.startsAt, input.today);
  const lead = starts ? `${input.cycleName} starts ${starts}.` : `${input.cycleName} is next.`;
  const { visit, host } = input;
  const wish =
    visit && host
      ? `You’d like to visit ${visit} and host ${host}.`
      : visit
        ? `You’d like to visit ${visit}.`
        : host
          ? `You’d like to host ${host}.`
          : "Anyone you’d like to work with?";
  return { lead, rest: `${wish} Your school lead makes the pairs.` };
}

/** Whether the dashboard shows the line: the request cycle exists, hasn't started, and isn't the visit cards' cycle. */
export function showsNextCycle(
  askCycle: { id: string; starts_at: string | null } | null,
  currentCycleId: string | null,
  today: string,
): boolean {
  return !!askCycle && askCycle.starts_at !== null && askCycle.starts_at > today && askCycle.id !== currentCycleId;
}
