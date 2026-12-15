import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SiteHeader from "@/components/SiteHeader";
import CultureScanCard from "./CultureScanCard";
import LearningCard from "./LearningCard";
import LogConversationForm, { type PairOption } from "./LogConversationForm";
import ConversationJournal, { type JournalLog } from "./ConversationJournal";
import JournalHashOpener from "./JournalHashOpener";
import VisitCards, { firstName, fullName, type Colleague } from "./VisitCards";
import YourSchoolCard from "./YourSchoolCard";
import SuggestForm from "./SuggestForm";
import {
  DOMAIN_LABEL,
  ARCHETYPE_LABEL,
  TEACHING_STYLE,
  domainsForTags,
  type TeachingStyle,
} from "@/lib/domains";
import { defaultStrategicTag } from "@/lib/strategic-tag";
import { pickOpenSurvey } from "@/lib/survey-link";
import { pickCurrentCycle } from "@/lib/cycles";
import { canRequestPairing, pairableColleagues, requestCycle } from "@/lib/pairings";
import { cycleLine, visitSection, type VcPairing } from "@/lib/visit-cards";
import { timesOf, hasTimes, type ActivityTimes } from "@/lib/activity-time";
import { parseSchoolScan, unreleasedWaveAfter } from "@/lib/school-scan";
import { parseSchoolThemes } from "@/lib/school-themes";
import { DEMO_SCHOOL_ID } from "@/lib/demo";
import { mySuggestions, nextCycleSentence, showsNextCycle } from "@/lib/next-cycle";

export const dynamic = "force-dynamic";

export const metadata = { title: "Your dashboard" };

/**
 * The teacher's own view, organised around the cycle's visits (requirement T7, task 46): a main column (the visit
 * cards, the Culture Scan banner while a survey is open, the journal) and a sidebar (about you, professional
 * learning, your school).
 *
 * Everything runs on the session client. A teacher sees their own profile, the colleagues in faculty_directory,
 * their own pairings and the conversation logs they are a party to — no more, because the policies say so rather
 * than because this page remembers to filter. Partners' email addresses come from my_partner_emails() (script
 * 047), partners only; before 047 is on live, or on an error, the cards show no Email button.
 *
 * The reads run in two rounds, each in parallel: everything that needs only the reader's profile, then what needs
 * the first round (the records' times, the current cycle's themes).
 *
 * Nothing here reads survey_responses. The Culture Scan is anonymous, and a teacher's own answers are deliberately
 * unrecoverable — see CLAUDE.md.
 */

type Profile = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  department: string | null;
  teaching_style: string | null;
  archetype_id: string | null;
  inspiration: string | null;
  strength_tags: unknown;
  school_id: string | null;
  role: string | null;
};

type CycleRow = {
  id: string;
  name: string;
  status: string | null;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string | null;
  strategic_priority: string | null;
};

type PairingRow = VcPairing & { strategic_tag: string | null };

type SurveyRow = {
  id: string;
  wave: number | null;
  status: string | null;
  closes_at: string | null;
  created_at: string | null;
};

/** Messages another page can send a reader here with, as ?notice=<key>. */
const NOTICES: Record<string, string> = {
  "admin-only": "That page is for school leadership, so you were brought back here.",
  "report-admin-only": "The Culture Scan report is for school leadership, so you were brought back here.",
  // From /auth/callback when claim_my_profile() finds the email on more than one roster (A5).
  "roster-ambiguous":
    "Your email is on more than one roster, so your account was not linked to any of them. Ask your school lead to sort it out.",
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string | string[]; log?: string | string[] }>;
}) {
  const { notice: noticeKey, log: logParam } = await searchParams;
  const notice = typeof noticeKey === "string" ? NOTICES[noticeKey] : undefined;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/dashboard");

  const { data: meRow } = await supabase
    .from("profiles")
    .select(
      "id, first_name, last_name, department, teaching_style, archetype_id, inspiration, strength_tags, school_id, role"
    )
    .eq("auth_user_id", user.id)
    .maybeSingle();

  const me = meRow as Profile | null;

  if (!me) {
    return (
      <>
        <SiteHeader />
        <main className="wrap tch-denied">
          <h1>Your dashboard</h1>
          <p>
            No teacher profile is linked to {user.email}. Ask your school lead to add you to the
            roster.
          </p>
          {notice ? (
            <p className="tch-notice" role="status">
              {notice}
            </p>
          ) : null}
        </main>
      </>
    );
  }

  const myDomains = domainsForTags(me.strength_tags);
  const myStyle = me.teaching_style ? TEACHING_STYLE[me.teaching_style as TeachingStyle] : null;
  const myArchetype = me.archetype_id ? ARCHETYPE_LABEL[me.archetype_id] : null;
  const schoolId = me.school_id;
  const now = new Date();
  // A UTC YYYY-MM-DD, as the rest of the app (C13: a cycle has ended when its end date is before today).
  const today = now.toISOString().slice(0, 10);

  // Round 1: everything that needs only the profile.
  const [
    { data: pairingRows },
    { data: peopleRows },
    { data: cycleRows },
    { data: surveyRows },
    { data: logRows },
    { data: scanData },
    { data: emailRows },
  ] = await Promise.all([
    // The caller's pairings, any status and cycle. RLS (011) restricts these to their own either way.
    supabase
      .from("pairings")
      .select("id, host_id, visitor_id, domain, strategic_tag, cycle_id, status, requested_by, created_at")
      .or(`host_id.eq.${me.id},visitor_id.eq.${me.id}`),
    // Colleagues come from faculty_directory (031, 040): only the columns a colleague may see, this school only.
    supabase
      .from("faculty_directory")
      .select("id, first_name, last_name, department, archetype_id, strength_tags, role")
      .order("last_name")
      .order("first_name"),
    // The school's cycles ("same school reads cycles").
    schoolId
      ? supabase
          .from("cycles")
          .select("id, name, status, starts_at, ends_at, created_at, strategic_priority")
          .eq("school_id", schoolId)
      : Promise.resolve({ data: [] }),
    // The school's surveys ("school members can read surveys"): the banner's open one (S6), and a newer closed
    // one without a result.
    schoolId
      ? supabase.from("surveys").select("id, wave, status, closes_at, created_at").eq("school_id", schoolId)
      : Promise.resolve({ data: [] }),
    // The journal. 011 scopes this to logs the caller is host or visitor on.
    supabase
      .from("conversation_logs")
      .select(
        "id, pairing_id, cycle_id, domain, strategic_tag, vision, strength_noted, more_frequently, less_frequently, resources, status, submitted_at, created_at, host_id, visitor_id, logged_by, strength_tags"
      )
      .order("submitted_at", { ascending: false, nullsFirst: true })
      .order("created_at", { ascending: false }),
    // T2: the four means of the school's latest released survey (script 039), totals only. null when none is
    // released; an error (say, before 039 is on live) shows nothing too.
    schoolId ? supabase.rpc("school_culture_scan") : Promise.resolve({ data: null }),
    // T5, T7: partners' addresses (script 047). An error (before 047 is on live) leaves no Email buttons.
    supabase.rpc("my_partner_emails"),
  ]);

  const pairings = (pairingRows ?? []) as PairingRow[];
  const people = new Map(((peopleRows ?? []) as Colleague[]).map((p) => [p.id, p]));
  const cycles = (cycleRows ?? []) as CycleRow[];
  const surveys = (surveyRows ?? []) as SurveyRow[];
  const logs = (logRows ?? []) as JournalLog[];
  const currentCycle = pickCurrentCycle(cycles);
  // Where a request goes (C14, task 50): the active cycle while it runs, else the next one to start.
  const askCycle = requestCycle(cycles, today);
  const cyclePriority = new Map(cycles.map((c) => [c.id, c.strategic_priority]));

  const emails = new Map<string, string>();
  if (Array.isArray(emailRows)) {
    for (const row of emailRows as { profile_id?: unknown; email?: unknown }[]) {
      if (typeof row.profile_id === "string" && typeof row.email === "string" && row.email) {
        emails.set(row.profile_id, row.email);
      }
    }
  }

  // Round 2: the records' times (H1, script 043: the times of exactly the records the reader can read) and the
  // current cycle's themes (T2, script 042: preset tags and domains, counts under 5 hidden). An error shows no
  // times, or no themes.
  const [{ data: timeRows }, { data: themesData }] = await Promise.all([
    logs.length > 0
      ? supabase
          .from("activity_times")
          .select("log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end")
          .in(
            "log_id",
            logs.map((l) => l.id)
          )
      : Promise.resolve({ data: [] }),
    currentCycle ? supabase.rpc("school_themes", { p_cycle: currentCycle.id }) : Promise.resolve({ data: null }),
  ]);
  const timesByLog = new Map<string, ActivityTimes>();
  for (const row of timeRows ?? []) {
    const t = timesOf(row);
    if (t && hasTimes(t)) timesByLog.set(String((row as { log_id: unknown }).log_id), t);
  }
  const schoolScan = parseSchoolScan(scanData);
  const schoolThemes = parseSchoolThemes(themesData);
  const openSurveyId = pickOpenSurvey(surveys, now)?.id ?? null;
  const unreleasedWave = unreleasedWaveAfter(surveys, schoolScan?.surveyId ?? null, now);

  // The visit cards (T7): the current cycle's pairings, records and times.
  const isTeacher = canRequestPairing(me.role);
  const section = currentCycle
    ? visitSection({
        meId: me.id,
        cycle: currentCycle,
        activeCycleId: askCycle?.id ?? null,
        today,
        pairings,
        logs,
        timesByLog,
      })
    : null;
  const colleagues = pairableColleagues([...people.values()], me.id).map((p) => ({
    id: p.id,
    name: fullName(p),
    department: p.department,
  }));
  const requestTag = defaultStrategicTag(null, askCycle?.strategic_priority ?? null);

  // C14: while the request cycle is one that hasn't started, one line about it under the visit cards, with the
  // teacher's own suggestions for it (one per role, no status) and "+ Suggest a colleague".
  const nextCycle = isTeacher && askCycle && showsNextCycle(askCycle, currentCycle?.id ?? null, today) ? askCycle : null;
  const nextLine = nextCycle
    ? (() => {
        const mine = mySuggestions(pairings, me.id, nextCycle.id);
        const partner = (p: PairingRow | null, other: "host_id" | "visitor_id") =>
          p ? fullName(people.get(p[other] ?? "")) : null;
        return nextCycleSentence({
          cycleName: nextCycle.name,
          startsAt: nextCycle.starts_at,
          today,
          visit: partner(mine.visit, "host_id"),
          host: partner(mine.host, "visitor_id"),
        });
      })()
    : null;

  // For the journal: colleagues' names, cycles' names and each pairing's domain (the edit form's fallback for a
  // draft saved without one, V11).
  const names = new Map([...people].map(([id, p]) => [id, fullName(p)]));
  const cycleNames = new Map(cycles.map((c) => [c.id, c.name]));
  const pairDomains = new Map(pairings.map((p) => [p.id, p.domain]));

  // The log form offers the current cycle's approved pairings only (task 38): a finished cycle's records stay as
  // they are. Drafts on older pairings stay editable.
  const pairOptions: PairOption[] = currentCycle
    ? pairings
        .filter((p) => p.status === "approved" && p.cycle_id === currentCycle.id)
        .map((p) => {
          const partner = people.get((p.host_id === me.id ? p.visitor_id : p.host_id) ?? "");
          return {
            id: p.id,
            partnerName: fullName(partner),
            partnerFirst: firstName(partner),
            domain: p.domain,
            defaultTag: defaultStrategicTag(p.strategic_tag, p.cycle_id ? cyclePriority.get(p.cycle_id) : null),
          };
        })
    : [];
  // "Log this visit" (?log=<pairing>): honoured only for one of those pairings; anything else is ignored.
  const initialPairingId =
    typeof logParam === "string" && pairOptions.some((p) => p.id === logParam) ? logParam : null;

  const headLine = [me.department, currentCycle && section ? cycleLine(currentCycle, section.ended) : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <SiteHeader />
      <main className="wrap tch tch-wide">
        {notice ? (
          <p className="tch-notice" role="status">
            {notice}
          </p>
        ) : null}
        <header className="tch-head tch-head-row">
          <div>
            <p className="mono tch-eyebrow">Your dashboard</p>
            <h1>{fullName(me)}</h1>
          </div>
          {headLine ? <p className="tch-head-line">{headLine}</p> : null}
        </header>

        <div className="tch-layout">
          <div className="tch-main">
            <VisitCards
              cycle={currentCycle}
              section={section}
              isTeacher={isTeacher}
              people={people}
              myDomains={myDomains}
              myArchetype={myArchetype}
              emails={emails}
              demo={schoolId === DEMO_SCHOOL_ID}
              colleagues={colleagues}
              defaultTag={requestTag}
            />

            {nextCycle && nextLine ? (
              <section className="nc-line" aria-label={`Pairing for ${nextCycle.name}`}>
                <p>
                  <b>{nextLine.lead}</b> {nextLine.rest}
                </p>
                <SuggestForm colleagues={colleagues} askTag={!nextCycle.strategic_priority?.trim()} />
              </section>
            ) : null}

            {openSurveyId ? <CultureScanCard surveyId={openSurveyId} /> : null}

            {/* -------------------------------------------- conversation journal */}
            <section className="tch-card jr-card">
              <div className="tch-card-head">
                <h2>Conversation journal</h2>
                <span className="mono">
                  {logs.length} {logs.length === 1 ? "entry" : "entries"}
                </span>
              </div>

              <p className="tch-lede">
                Private to you and the colleague in each conversation. Your school lead sees how many
                conversations happened and in which domains, never what was said.
              </p>

              <LogConversationForm
                key={initialPairingId ?? "none"}
                pairs={pairOptions}
                initialPairingId={initialPairingId}
              />

              <ConversationJournal
                logs={logs}
                meId={me.id}
                names={names}
                pairDomains={pairDomains}
                cycleNames={cycleNames}
                timesByLog={timesByLog}
              />
              <JournalHashOpener />
            </section>
          </div>

          <aside className="tch-side" aria-label="About you and your school">
            {/* ------------------------------------------------ about you */}
            <section className="tch-card side-card tch-profile">
              <h2 className="mono side-label">About you</h2>

              {myDomains.length > 0 ? (
                <ul className="tch-chips">
                  {myDomains.map((d) => (
                    <li key={d}>{DOMAIN_LABEL[d]}</li>
                  ))}
                </ul>
              ) : null}

              {myStyle || myArchetype ? (
                <div className="side-pair">
                  {myStyle ? (
                    <div>
                      <span className="side-key">Teaching style</span>
                      <p className="tch-style">{myStyle.label}</p>
                      <p className="tch-tagline">{myStyle.tagline}</p>
                    </div>
                  ) : null}
                  {myArchetype ? (
                    <div>
                      <span className="side-key">Archetype</span>
                      <p className="tch-style">{myArchetype}</p>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* The inspiration sentence carries no header, by design. It reads as something the teacher said,
                  not a field they filled in. */}
              {me.inspiration ? <blockquote className="tch-quote">{me.inspiration}</blockquote> : null}
            </section>

            <LearningCard meId={me.id} schoolId={schoolId} />

            {schoolScan || schoolThemes ? (
              <YourSchoolCard
                scan={schoolScan}
                themes={schoolThemes}
                cycleName={currentCycle?.name ?? null}
                unreleasedWave={unreleasedWave}
              />
            ) : null}
          </aside>
        </div>
      </main>
    </>
  );
}
