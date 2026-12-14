import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SiteHeader from "@/components/SiteHeader";
import CultureScanCard from "./CultureScanCard";
import CycleStatusCard from "./CycleStatusCard";
import LearningCard from "./LearningCard";
import CultureScanScores from "@/components/CultureScanScores";
import SchoolThemesCard from "./SchoolThemesCard";
import LogConversationForm from "./LogConversationForm";
import PairingRequests from "./PairingRequests";
import ConversationJournal, { type JournalLog } from "./ConversationJournal";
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
import { cycleStatus, type StatusLog } from "@/lib/cycle-status";
import { parseSchoolScan, schoolScanProps, schoolScanTitle } from "@/lib/school-scan";
import { parseSchoolThemes } from "@/lib/school-themes";

export const dynamic = "force-dynamic";

export const metadata = { title: "Your dashboard" };

/**
 * The teacher's own view.
 *
 * Everything runs on the session client. A teacher sees their own profile, the
 * colleagues they are paired with, and the conversation logs they are a party
 * to — no more, because 011's policies say so rather than because this page
 * remembers to filter. The queries below are written to be correct anyway; RLS
 * is the floor, not the plan.
 *
 * Nothing here reads survey_responses. The Culture Scan is anonymous, and a
 * teacher's own answers are deliberately unrecoverable — see CLAUDE.md.
 */

function fullName(p: { first_name: string | null; last_name: string | null } | null) {
  if (!p) return "A colleague";
  return [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || "A colleague";
}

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
  searchParams: Promise<{ notice?: string | string[] }>;
}) {
  const { notice: noticeKey } = await searchParams;
  const notice = typeof noticeKey === "string" ? NOTICES[noticeKey] : undefined;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/dashboard");

  const { data: meRow } = await supabase
    .from("profiles")
    .select(
      "id, first_name, last_name, department, teaching_style, archetype_id, inspiration, strength_tags, school_id"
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
  const myStyle = me.teaching_style
    ? TEACHING_STYLE[me.teaching_style as TeachingStyle]
    : null;
  const myArchetype = me.archetype_id ? ARCHETYPE_LABEL[me.archetype_id] : null;

  // Pairings the caller is in. RLS restricts these to their own either way.
  const { data: pairingRows } = await supabase
    .from("pairings")
    .select("id, host_id, visitor_id, domain, strategic_tag, cycle_id, status")
    .or(`host_id.eq.${me.id},visitor_id.eq.${me.id}`)
    .eq("status", "approved");

  const pairs = pairingRows ?? [];
  const partnerIds = pairs.map((p) => (p.host_id === me.id ? p.visitor_id : p.host_id));

  // Colleagues come from faculty_directory (031): only the columns a colleague
  // may see, and only this school. profiles itself shows a teacher only their
  // own row.
  const { data: partnerRows } = partnerIds.length
    ? await supabase
        .from("faculty_directory")
        .select("id, first_name, last_name, department, teaching_style, archetype_id, strength_tags")
        .in("id", partnerIds)
    : { data: [] };

  // The school's cycles ("same school reads cycles"). V2: a log's strategic tag
  // defaults to the pairing's tag, else its cycle's strategic priority (never
  // the school's). T1: the current cycle, for the status card and the co-mentor
  // list (a pairing's cycle is always in the pairing's school, 019).
  const { data: cycleRows } = me.school_id
    ? await supabase
        .from("cycles")
        .select("id, name, status, starts_at, ends_at, strategic_priority")
        .eq("school_id", me.school_id)
    : { data: [] };
  const cycles = (cycleRows ?? []) as {
    id: string;
    name: string;
    status: string | null;
    starts_at: string | null;
    ends_at: string | null;
    strategic_priority: string | null;
  }[];
  const cyclePriority = new Map(cycles.map((c) => [c.id, c.strategic_priority]));
  const currentCycle = pickCurrentCycle(cycles);
  const cyclePairs = currentCycle ? pairs.filter((p) => p.cycle_id === currentCycle.id) : [];

  const partners = new Map(
    (partnerRows ?? []).map((p) => [p.id, p as unknown as Profile])
  );

  // The Culture Scan card links to the school's newest open survey (S6). Surveys
  // are readable by the school's members ("school members can read surveys").
  const { data: surveyRows } = me.school_id
    ? await supabase
        .from("surveys")
        .select("id, wave, status, closes_at, created_at")
        .eq("school_id", me.school_id)
    : { data: [] };
  const openSurveyId = pickOpenSurvey(surveyRows ?? [], new Date())?.id ?? null;

  // T2: the four means of the school's latest released survey (script 039),
  // totals only. null when none is released; an error (say, before 039 is on
  // live) shows nothing too.
  const { data: scanData } = me.school_id
    ? await supabase.rpc("school_culture_scan")
    : { data: null };
  const schoolScan = parseSchoolScan(scanData);

  // T2: themes for the current cycle (script 042): preset strength tags and domains on the school's submitted
  // records, counts under 5 hidden. Fixed labels only. An error (say, before 042 is on live) shows nothing.
  const { data: themesData } = currentCycle
    ? await supabase.rpc("school_themes", { p_cycle: currentCycle.id })
    : { data: null };
  const schoolThemes = parseSchoolThemes(themesData);

  // The journal. 011 scopes this to logs the caller is host or visitor on.
  const { data: logRows } = await supabase
    .from("conversation_logs")
    .select(
      "id, pairing_id, cycle_id, domain, strategic_tag, vision, strength_noted, more_frequently, less_frequently, resources, status, submitted_at, created_at, host_id, visitor_id, logged_by, strength_tags"
    )
    .order("submitted_at", { ascending: false, nullsFirst: true })
    .order("created_at", { ascending: false });

  const logs = (logRows ?? []) as JournalLog[];

  // T1: hosted, visited and debrief written in the current cycle (C5's rules).
  const myCycleStatus = currentCycle
    ? cycleStatus({
        meId: me.id,
        cycleId: currentCycle.id,
        pairings: pairs,
        logs: (logRows ?? []) as StatusLog[],
      })
    : null;
  // For the journal: co-mentors' names, and each pairing's domain (the edit
  // form's fallback for a draft saved without one, V11).
  const names = new Map([...partners].map(([id, p]) => [id, fullName(p)]));
  const pairDomains = new Map(pairs.map((p) => [p.id as string, p.domain as string | null]));

  // The log form offers the current cycle's pairings only (task 38): a finished
  // cycle's records stay as they are. Drafts on older pairings stay editable.
  const pairOptions = cyclePairs.map((p) => ({
    id: p.id,
    partnerName: fullName(partners.get(p.host_id === me.id ? p.visitor_id : p.host_id) ?? null),
    domain: p.domain,
    defaultTag: defaultStrategicTag(p.strategic_tag, cyclePriority.get(p.cycle_id)),
  }));

  return (
    <>
      <SiteHeader />
      <main className="wrap tch">
        {notice ? (
          <p className="tch-notice" role="status">
            {notice}
          </p>
        ) : null}
        <header className="tch-head">
          <p className="mono tch-eyebrow">Your dashboard</p>
          <h1>{fullName(me)}</h1>
        </header>

        {/* T1: the teacher's own status in the current cycle (task 31). */}
        <CycleStatusCard cycle={currentCycle} status={myCycleStatus} />
        <LearningCard meId={me.id} schoolId={me.school_id} />

        <div className="tch-top">
          {/* ------------------------------------------------ profile card */}
          <section className="tch-card tch-profile">
            <div className="tch-ident">
              <h2>{fullName(me)}</h2>
              {me.department ? <p className="tch-dept">{me.department}</p> : null}
            </div>

            {myDomains.length > 0 ? (
              <div className="tch-block">
                <span className="mono">Strong in</span>
                <ul className="tch-chips">
                  {myDomains.map((d) => (
                    <li key={d}>{DOMAIN_LABEL[d]}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {myStyle ? (
              <div className="tch-block">
                <span className="mono">Teaching style</span>
                <p className="tch-style">{myStyle.label}</p>
                <p className="tch-tagline">{myStyle.tagline}</p>
              </div>
            ) : null}

            {myArchetype ? (
              <div className="tch-block">
                <span className="mono">Archetype</span>
                <p className="tch-style">{myArchetype}</p>
              </div>
            ) : null}

            {/* The inspiration sentence carries no header, by design. It reads
                as something the teacher said, not a field they filled in. */}
            {me.inspiration ? <blockquote className="tch-quote">{me.inspiration}</blockquote> : null}
          </section>

          {/* ----------------------------------------------- co-mentor cards */}
          <section className="tch-card">
            <div className="tch-card-head">
              <h2>Your co-mentors</h2>
              <span className="mono">
                {cyclePairs.length} in {currentCycle?.name ?? "this cycle"}
              </span>
            </div>

            {cyclePairs.length === 0 ? (
              <p className="tch-empty">No pairings this cycle yet.</p>
            ) : (
              <ul className="tch-mentors">
                {cyclePairs.map((p) => {
                  const partner = partners.get(p.host_id === me.id ? p.visitor_id : p.host_id);
                  const theirDomains = domainsForTags(partner?.strength_tags);
                  const shared = myDomains.filter((d) => theirDomains.includes(d));
                  const theirArchetype = partner?.archetype_id
                    ? ARCHETYPE_LABEL[partner.archetype_id]
                    : null;
                  const contrast =
                    myArchetype && theirArchetype && myArchetype !== theirArchetype;
                  const iHost = p.host_id === me.id;

                  return (
                    <li key={p.id} className="tch-mentor">
                      <div className="tch-mentor-top">
                        <b>{fullName(partner ?? null)}</b>
                        <span className="tch-dept">{partner?.department}</span>
                      </div>

                      <p className="tch-role">
                        {iHost
                          ? "They visit your classroom."
                          : "You visit their classroom."}
                        {p.domain ? ` Focus: ${DOMAIN_LABEL[p.domain] ?? p.domain}.` : ""}
                      </p>

                      {/* Shared-focus, not complementary strengths: every pair in
                          this data is strong in the same domains. The contrast
                          that makes the pairing useful is the archetype. */}
                      {shared.length > 0 ? (
                        <p className="tch-insight">
                          You’re both strong in{" "}
                          <b>{shared.map((d) => DOMAIN_LABEL[d]).join(" and ")}</b>, so this is
                          peer coaching rather than teaching.
                          {contrast ? (
                            <>
                              {" "}
                              You come at it as a <b>{myArchetype}</b>, they come at it as a{" "}
                              <b>{theirArchetype}</b>.
                            </>
                          ) : null}
                        </p>
                      ) : contrast ? (
                        <p className="tch-insight">
                          You come at it as a <b>{myArchetype}</b>, they come at it as a{" "}
                          <b>{theirArchetype}</b>.
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* C3: ask for a pairing; requests not yet approved (task 16). */}
        <PairingRequests meId={me.id} schoolId={me.school_id} />

        {/* -------------------------------------------- conversation journal */}
        <section className="tch-card">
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

          <LogConversationForm pairs={pairOptions} />

          <ConversationJournal logs={logs} meId={me.id} names={names} pairDomains={pairDomains} />
        </section>

        <CultureScanCard surveyId={openSurveyId} />

        {schoolScan ? (
          <section className="tch-card tch-scan">
            <div className="tch-card-head">
              <h2>{schoolScanTitle(schoolScan)}</h2>
            </div>
            <p className="tch-lede">
              What your colleagues said, together. Shown once a Culture Scan has closed with enough
              answers that no one’s can be picked out.
            </p>
            <CultureScanScores {...schoolScanProps(schoolScan)} />
          </section>
        ) : null}

        {/* T2: what the school is noticing in the current cycle (task 41). */}
        {currentCycle && schoolThemes ? (
          <SchoolThemesCard cycleName={currentCycle.name} themes={schoolThemes} />
        ) : null}
      </main>
    </>
  );
}
