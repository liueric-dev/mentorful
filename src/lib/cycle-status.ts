/**
 * A teacher's own cycle status (requirement T1, task 31): hosted, visited and debrief written, with C5's rules,
 * the same ones `completion_totals()` (script 029) counts for the lead:
 *
 * - hosted:  an approved pairing of the cycle where the teacher is the host has a submitted record;
 * - visited: an approved pairing of the cycle where the teacher is the visitor has a submitted record;
 * - debrief: the teacher wrote (`logged_by`) a submitted record in the cycle.
 *
 * Drafts never count. Worked out from what the teacher can already read (their own pairings, and the records of
 * their pairings); nothing is stored.
 *
 * Pure: no imports, so `npm test` loads it directly.
 */

export type StatusPairing = {
  id: string;
  host_id: string | null;
  visitor_id: string | null;
  status: string | null;
  cycle_id: string | null;
};

export type StatusLog = {
  pairing_id: string | null;
  cycle_id: string | null;
  logged_by: string | null;
  status: string | null;
};

export type CycleStatus = {
  /** In at least one approved pairing of the cycle. */
  paired: boolean;
  hosted: boolean;
  visited: boolean;
  debrief: boolean;
  /** All three. */
  complete: boolean;
};

export function cycleStatus(input: {
  meId: string;
  cycleId: string;
  pairings: readonly StatusPairing[];
  logs: readonly StatusLog[];
}): CycleStatus {
  const { meId, cycleId, pairings, logs } = input;
  const submitted = logs.filter((l) => l.status === "submitted");
  const recorded = new Set(submitted.map((l) => l.pairing_id));

  const mine = pairings.filter(
    (p) => p.status === "approved" && p.cycle_id === cycleId && (p.host_id === meId || p.visitor_id === meId)
  );
  const hosted = mine.some((p) => p.host_id === meId && recorded.has(p.id));
  const visited = mine.some((p) => p.visitor_id === meId && recorded.has(p.id));
  const debrief = submitted.some((l) => l.logged_by === meId && l.cycle_id === cycleId);

  return { paired: mine.length > 0, hosted, visited, debrief, complete: hosted && visited && debrief };
}
