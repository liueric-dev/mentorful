import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { timesOf, type ActivityTimes } from "@/lib/activity-time";
import { learningRows, type LearningCycle, type LearningLog, type LearningRow } from "@/lib/learning-record";
import { CREDIT_REQUEST_COLUMNS, parseCreditRequests, type CreditRequest } from "@/lib/pd-credit";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type SchoolCycle = LearningCycle & { status: string | null; ends_at: string | null };

export type MyLearning = {
  rows: LearningRow[];
  cycles: SchoolCycle[];
  /** The reader's own PD credit requests (task 48, script 051); null when they can't be read (051 not applied). */
  requests: CreditRequest[] | null;
};

/**
 * The reader's professional learning rows (H2; task 43), on the session client: the school's cycles ("same school
 * reads cycles"), the submitted records the reader is part of (011's pair-only policy), their times (043's policy:
 * the times of records the reader can read) and, when `withNames`, the partners' names from faculty_directory
 * (031). A failed read gives fewer rows or no minutes, never another person's data.
 *
 * For PD credit (task 48): the records' pairings' status (a participant reads their own pairings), so a row says
 * whether a request may include it, and the reader's own requests ("teacher reads own requests", 051; the
 * explicit teacher filter also keeps a lead's school-wide read out).
 */
export async function myLearning(
  supabase: Supabase,
  meId: string,
  schoolId: string | null,
  withNames: boolean
): Promise<MyLearning> {
  const [{ data: cycleRows }, { data: logRows }, requestsRead] = await Promise.all([
    schoolId
      ? supabase.from("cycles").select("id, name, academic_year, starts_at, ends_at, status").eq("school_id", schoolId)
      : Promise.resolve({ data: [] }),
    supabase
      .from("conversation_logs")
      .select("id, cycle_id, host_id, visitor_id, status, submitted_at, pairing_id")
      .eq("status", "submitted")
      .or(`host_id.eq.${meId},visitor_id.eq.${meId}`),
    supabase.from("pd_credit_requests").select(CREDIT_REQUEST_COLUMNS).eq("teacher_id", meId),
  ]);
  const cycles = (cycleRows ?? []) as SchoolCycle[];
  const logs = (logRows ?? []) as LearningLog[];

  const timesByLog = new Map<string, ActivityTimes>();
  const names = new Map<string, string>();
  const approved = new Set<string>();
  if (logs.length > 0) {
    const partnerIds = [...new Set(logs.map((l) => (l.host_id === meId ? l.visitor_id : l.host_id)))].filter(
      (id): id is string => Boolean(id)
    );
    const pairingIds = [...new Set(logs.map((l) => l.pairing_id).filter((id): id is string => Boolean(id)))];
    const [{ data: timeRows }, { data: partnerRows }, { data: pairingRows }] = await Promise.all([
      supabase
        .from("activity_times")
        .select("log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end")
        .in(
          "log_id",
          logs.map((l) => l.id)
        ),
      withNames && partnerIds.length
        ? supabase.from("faculty_directory").select("id, first_name, last_name").in("id", partnerIds)
        : Promise.resolve({ data: [] }),
      pairingIds.length
        ? supabase.from("pairings").select("id").in("id", pairingIds).eq("status", "approved")
        : Promise.resolve({ data: [] }),
    ]);
    for (const p of (pairingRows ?? []) as { id: string }[]) approved.add(p.id);
    for (const row of timeRows ?? []) {
      const t = timesOf(row);
      if (t) timesByLog.set(String((row as { log_id: unknown }).log_id), t);
    }
    for (const p of (partnerRows ?? []) as { id: string; first_name: string | null; last_name: string | null }[]) {
      const name = [p.first_name, p.last_name].filter(Boolean).join(" ").trim();
      if (name) names.set(p.id, name);
    }
  }

  return {
    rows: learningRows(meId, logs, timesByLog, cycles, names, approved),
    cycles,
    requests: requestsRead.error ? null : parseCreditRequests(requestsRead.data),
  };
}

export type LearningRecord =
  | { linked: false; email: string | null }
  | {
      linked: true;
      teacher: string;
      school: string;
      schoolId: string | null;
      rows: LearningRow[];
      cycles: SchoolCycle[];
      requests: CreditRequest[] | null;
      /** The school's leads' names, for the review step (faculty_directory, role admin). */
      leads: string[];
    };

/** What the record page and its print view show. Sends a reader who isn't signed in to /login, back to `path`. */
export async function loadLearningRecord(path: string): Promise<LearningRecord> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${path}`);

  const { data: me } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, school_id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!me) return { linked: false, email: user.email ?? null };

  const [{ data: school }, learning, { data: leadRows }] = await Promise.all([
    me.school_id
      ? supabase.from("schools").select("name").eq("id", me.school_id).maybeSingle()
      : Promise.resolve({ data: null }),
    myLearning(supabase, me.id, me.school_id, true),
    me.school_id
      ? supabase
          .from("faculty_directory")
          .select("first_name, last_name")
          .eq("school_id", me.school_id)
          .eq("role", "admin")
      : Promise.resolve({ data: [] }),
  ]);
  const leads = ((leadRows ?? []) as { first_name: string | null; last_name: string | null }[])
    .map((p) => [p.first_name, p.last_name].filter(Boolean).join(" ").trim())
    .filter(Boolean)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return {
    linked: true,
    teacher: [me.first_name, me.last_name].filter(Boolean).join(" ").trim() || "You",
    school: (school as { name?: string } | null)?.name ?? "Your school",
    schoolId: me.school_id,
    rows: learning.rows,
    cycles: learning.cycles,
    requests: learning.requests,
    leads,
  };
}
