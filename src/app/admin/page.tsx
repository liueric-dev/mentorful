import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SiteHeader from "@/components/SiteHeader";
import { DEMO_DATE_NOTE, DEMO_SCHOOL_ID } from "@/lib/demo";
import { cyclePhase, leadToday } from "@/lib/cycle-phase";
import { requestCycle } from "@/lib/pairings";
import { parseSchoolThemes, type SchoolThemes } from "@/lib/school-themes";
import { loadLeadScans, type LeadScan } from "@/lib/report/data";
import { CREDIT_REQUEST_COLUMNS, creditDay, leadCreditView, parseCreditRequests, type LeadCreditView } from "@/lib/pd-credit";
import {
  cultureView,
  departmentMixing,
  parsePace,
  scanWindowView,
  strengthsView,
  tile5,
  unavailableText,
  type CultureView,
  type Mixing,
  type Pace,
  type Released,
  type RpcResult,
  type ScanWindowView,
  type Unavailable,
} from "@/lib/lead-tiles";
import {
  approvalsStatus,
  crossShare,
  cycleStatus,
  districtLine,
  loggedShare,
  openTab,
  planNext,
  planStatus,
  priorityShare,
  scanStatus,
  suggestionTags,
  tookPartShare,
  type PlanNext,
  type Suggestion,
} from "@/lib/lead-tabs";
import LeadershipTabs from "./LeadershipTabs";
import {
  ApprovalsPanel,
  CyclePanel,
  PlanPanel,
  ScanPanel,
  type CyclePanelProps,
  type CycleShares,
  type PanelCycle,
  type SuggestionRow,
} from "./LeadPanels";

export const dynamic = "force-dynamic";

export const metadata = { title: "Admin" };

/**
 * The leadership page (task 50; D12-D15): four tabs named by purpose, Plan, This cycle, Culture Scan and
 * Approvals, each with one status line, switched in the browser (LeadershipTabs) with `?tab=` kept in the URL.
 * Which tab opens comes from the cycles' dates (C13, src/lib/cycle-phase.ts; old `?tile=` links map onto the tabs);
 * for the demo school "today" is DEMO_TODAY (M8). What each tab says is worked out in src/lib/lead-tabs.ts and
 * src/lib/lead-tiles.ts; the panels are server components in LeadPanels.tsx.
 *
 * Every read runs on the caller's SESSION client, so RLS and each function's own gate scope the page to the
 * reader's school; they are asked in two rounds of parallel calls (the second needs the cycles and the open
 * survey), once per page load. Conversation records stay pair-private: only counts come back (completion_totals,
 * visit_pace, professional_learning_totals, strategic_alignment, school_themes), and the Culture Scan only as
 * culture_scan_aggregate()'s totals. The named reads are the pending pairing suggestions (C3: the lead decides
 * them, and the map already names pairs) and the PD hours requests (task 48, H7: only what a teacher chose to
 * send, D4 loosened). A function not on the site yet (PGRST202) shows its part's "not set up on this site yet".
 */

type CycleRow = PanelCycle;

type Teacher = { id: string; first_name: string | null; last_name: string | null; department: string | null };
type PairingRow = { id: string; cycle_id: string | null; host_id: string; visitor_id: string };
type Member = { id: string; email: string | null };

type Rpc = { data: unknown; error: { code?: string; message: string } | null };

function rpcResult(r: Rpc | null): RpcResult | null {
  if (!r) return null;
  if (r.error) return { unavailable: r.error.code === "PGRST202" ? "not-set-up" : "error" };
  return { data: r.data };
}

function paceOf(r: Rpc | null): Pace | Unavailable | null {
  const x = rpcResult(r);
  if (x === null) return null;
  if ("unavailable" in x) return x;
  return parsePace(x.data) ?? { unavailable: "error" };
}

/** A survey the database released, as the Culture Scan tab compares it. */
function released(scan: LeadScan | null): Released | null {
  if (!scan || !scan.load || scan.load.status !== "ok") return null;
  return { survey: scan.load.survey, closesAt: scan.survey.closes_at, stats: scan.load.stats };
}

const fullName = (t: Teacher | undefined) => [t?.first_name, t?.last_name].filter(Boolean).join(" ").trim() || "Someone";

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; tile?: string | string[] }>;
}) {
  const { tab: tabParam, tile: tileParam } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin");

  const { data: me } = await supabase
    .from("profiles")
    .select("id, school_id, role")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  // Authorization, not just authentication: RLS scopes the data to the reader's school; this keeps a non-admin
  // from seeing the page frame at all.
  if (!me || me.role !== "admin") {
    return (
      <>
        <SiteHeader />
        <main className="wrap adm-denied">
          <h1>Leadership dashboard</h1>
          <p>This page is for school leadership. Your account doesn’t have admin access.</p>
        </main>
      </>
    );
  }
  if (!me.school_id) {
    return (
      <>
        <SiteHeader />
        <main className="wrap adm-denied">
          <h1>Leadership dashboard</h1>
          <p>Your profile isn’t attached to a school yet.</p>
        </main>
      </>
    );
  }

  const schoolId: string = me.school_id;
  const demo = schoolId === DEMO_SCHOOL_ID;
  const now = new Date();
  const today = leadToday(schoolId, now);

  // Round 1: everything that doesn't depend on which cycle or survey a tab is about.
  const [
    { data: school },
    { data: cycleRows, error: cyclesError },
    { data: teacherRows, error: teachersError },
    { data: pairingRows, error: pairingsError },
    { data: pendingRows },
    roster,
    scans,
    creditRead,
  ] = await Promise.all([
    supabase.from("schools").select("name").eq("id", schoolId).maybeSingle(),
    supabase
      .from("cycles")
      .select("id, name, status, starts_at, ends_at, strategic_priority, created_at")
      .eq("school_id", schoolId),
    // Faculty = the school's teachers (040's role; C11, D8), through faculty_directory (031).
    supabase
      .from("faculty_directory")
      .select("id, first_name, last_name, department")
      .eq("school_id", schoolId)
      .eq("role", "teacher"),
    // Every cycle's approved pairs: Plan's mixing and next-cycle count, each cycle's cross-department share.
    supabase
      .from("pairings")
      .select("id, cycle_id, host_id, visitor_id")
      .eq("school_id", schoolId)
      .eq("status", "approved"),
    // C3, C14: pairing suggestions waiting for this lead, any cycle; the requester is requested_by.
    supabase
      .from("pairings")
      .select("id, host_id, visitor_id, requested_by, cycle_id, created_at")
      .eq("school_id", schoolId)
      .eq("status", "pending")
      .order("created_at", { ascending: true }),
    supabase.rpc("school_roster"),
    loadLeadScans(schoolId, now),
    // Approvals: PD hours requests the school's teachers sent (H7, task 48; "lead reads school's requests", 051).
    // Any error (051 not on the site yet) leaves the section out.
    supabase.from("pd_credit_requests").select(CREDIT_REQUEST_COLUMNS).eq("school_id", schoolId),
  ]);

  const cycles = (cycleRows ?? []) as (CycleRow & { created_at?: string | null })[];
  const teachers = (teacherRows ?? []) as Teacher[];
  const pairings = (pairingRows ?? []) as PairingRow[];
  const pending = (pendingRows ?? []) as Suggestion[];
  const members = roster.error ? null : ((roster.data ?? []) as Member[]);

  const phase = cyclePhase(cycles, today);
  const running = phase.running;
  // The ended view: the latest ended cycle and up to two before it, oldest first.
  const endedThree = running ? [] : phase.ended.slice(0, 3).reverse();
  const shareCycles: CycleRow[] = running ? [running] : endedThree;
  const openSurvey = "unavailable" in scans ? null : (scans.open?.survey ?? null);

  // Round 2: the cycle and survey figures, at once.
  const [shareRpcs, learningRpc, themesRpc, sentRpc, latestCompletion] = await Promise.all([
    Promise.all(
      shareCycles.map((c) =>
        Promise.all([
          supabase.rpc("completion_totals", { p_cycle: c.id }),
          supabase.rpc("strategic_alignment", { p_cycle: c.id }),
          supabase.rpc("visit_pace", { p_cycle: c.id }),
        ]),
      ),
    ),
    // The district line: the ended cycle's hours.
    !running && phase.latestEnded
      ? supabase.rpc("professional_learning_totals", { p_cycle: phase.latestEnded.id })
      : Promise.resolve(null),
    !running && phase.latestEnded ? supabase.rpc("school_themes", { p_cycle: phase.latestEnded.id }) : Promise.resolve(null),
    openSurvey ? supabase.rpc("survey_invitations_sent", { p_survey: openSurvey.id }) : Promise.resolve(null),
    // Plan's "x% took part in the latest ended cycle" while another cycle runs.
    running && phase.latestEnded
      ? supabase.rpc("completion_totals", { p_cycle: phase.latestEnded.id })
      : Promise.resolve(null),
  ]);

  // ---------------------------------------------------------------------------------------------- mixing
  const oldestFirst = [...cycles].sort((a, b) =>
    (a.starts_at ?? "") < (b.starts_at ?? "") ? -1 : (a.starts_at ?? "") > (b.starts_at ?? "") ? 1 : 0,
  );
  const mixFailed = Boolean(teachersError || pairingsError);
  const mix: Mixing | null = mixFailed ? null : departmentMixing(teachers, pairings, oldestFirst);

  // ---------------------------------------------------------------------------------------------- This cycle
  const shares: CycleShares[] = shareCycles.map((c, i) => ({
    tookPart: tookPartShare(rpcResult(shareRpcs[i][0] as Rpc)),
    priority: priorityShare(rpcResult(shareRpcs[i][1] as Rpc), c.strategic_priority),
    logged: loggedShare(paceOf(shareRpcs[i][2] as Rpc)),
    cross: crossShare(mix, c.id),
  }));
  let themes: SchoolThemes | Unavailable | null = null;
  if (themesRpc) {
    const r = rpcResult(themesRpc as Rpc) as RpcResult;
    themes = "unavailable" in r ? r : (parseSchoolThemes(r.data) ?? { unavailable: "error" });
  }
  const last = shareCycles.length - 1;
  const cycleProps: CyclePanelProps = running
    ? { kind: "running", today, cycle: running, pace: paceOf(shareRpcs[0][2] as Rpc), soFar: shares[0] }
    : endedThree.length
      ? {
          kind: "ended",
          today,
          cycles: endedThree,
          shares,
          district: districtLine(rpcResult(shareRpcs[last][0] as Rpc), rpcResult(learningRpc as Rpc | null)),
          pace: paceOf(shareRpcs[last][2] as Rpc),
          strengths: strengthsView(themes),
        }
      : { kind: "none" };

  // ---------------------------------------------------------------------------------------------- Plan
  const next = phase.next;
  const plan: PlanNext | null = next
    ? planNext({
        teachers,
        approved: pairings.filter((p) => p.cycle_id === next.id),
        pending: pending.filter((p) => p.cycle_id === next.id),
        everUnpaired: mix ? mix.unpaired : [],
      })
    : null;
  const latestTook = running
    ? tookPartShare(rpcResult(latestCompletion as Rpc | null))
    : last >= 0
      ? shares[last].tookPart
      : null;
  const tookPartLatest =
    phase.latestEnded && latestTook && latestTook.kind === "value"
      ? { pct: latestTook.pct, name: phase.latestEnded.name }
      : null;

  // ---------------------------------------------------------------------------------------------- Culture Scan
  let scanView: ScanWindowView | null = null;
  let culture: CultureView | null = null;
  let headline: ReturnType<typeof tile5> | null = null;
  let includesSynthetic = false;
  const scanUnavailable = "unavailable" in scans ? unavailableText(scans) : null;
  if (!("unavailable" in scans)) {
    const withEmail = members ? members.filter((m) => m.email).length : 0;
    let sent: number | null = null;
    if (sentRpc && !sentRpc.error && members) {
      const ids = new Set(((sentRpc.data ?? []) as { profile_id: string }[]).map((r) => r.profile_id));
      sent = members.filter((m) => m.email && ids.has(m.id)).length;
    }
    scanView = scanWindowView({
      open: scans.open ? { survey: scans.open.survey, counts: scans.open.counts } : null,
      withEmail,
      sent,
      lastClosed: scans.latest ? { survey: scans.latest.survey, counts: scans.latest.counts } : null,
      anySurvey: scans.any,
      demo,
      now,
    });
    const latest = released(scans.latest);
    const previous = latest ? released(scans.previous) : null;
    const floorFrom = (s: LeadScan | null) => (s && !("unavailable" in s.counts) ? s.counts.floor : null);
    culture = cultureView({
      latest,
      previous,
      earlierNotReleased: latest && scans.previous && !previous ? scans.previous.survey.wave : null,
      floor: floorFrom(scans.open) ?? floorFrom(scans.latest),
    });
    headline = tile5(culture, now);
    const synth = (s: LeadScan | null) => s?.load?.status === "ok" && s.load.includesSynthetic;
    includesSynthetic = synth(scans.latest) || (culture.kind === "compare" && synth(scans.previous));
  }
  const openCounts = scanView?.kind === "open" && !("unavailable" in scanView.counts) ? scanView.counts : null;
  const scanLine = scanUnavailable
    ? `Culture Scan ${scanUnavailable}`
    : scanStatus(
        {
          open:
            scanView?.kind === "open"
              ? { wave: scanView.survey.wave, notSent: scanView.notSent, n: openCounts?.n ?? null, floor: openCounts?.floor ?? null }
              : null,
          recent:
            culture && culture.kind !== "none" && headline?.now
              ? { wave: culture.latest.survey.wave, headline: headline.headline }
              : null,
          lastClosed:
            !("unavailable" in scans) && scans.latest
              ? { wave: scans.latest.survey.wave, closes_at: scans.latest.survey.closes_at }
              : null,
        },
        today,
      );

  // ---------------------------------------------------------------------------------------------- Approvals
  const credit: LeadCreditView | null = creditRead.error ? null : leadCreditView(parseCreditRequests(creditRead.data));
  const people = new Map(teachers.map((t) => [t.id, t]));
  const cycleName = new Map(cycles.map((c) => [c.id, c.name]));
  const suggestions: SuggestionRow[] = pending.map((p) => {
    const requesterId = p.requested_by === p.host_id || p.requested_by === p.visitor_id ? p.requested_by : p.visitor_id;
    const otherId = requesterId === p.host_id ? p.visitor_id : p.host_id;
    const requester = people.get(requesterId as string);
    const other = people.get(otherId);
    return {
      id: p.id,
      requester: { name: fullName(requester), department: requester?.department ?? null },
      verb: requesterId === p.visitor_id ? "visiting" : "hosting",
      other: { name: fullName(other), department: other?.department ?? null },
      day: creditDay(p.created_at, schoolId),
      cycleName: p.cycle_id ? (cycleName.get(p.cycle_id) ?? null) : null,
      tags: suggestionTags({ requester: requester ?? null, other: other ?? null, mix }),
    };
  });
  const creditTeachers = credit ? new Set(credit.waiting.map((q) => q.teacher_id)).size : null;

  // ---------------------------------------------------------------------------------------------- tabs
  const initial = openTab(tabParam, tileParam, phase);
  const heads = [
    { id: "plan" as const, status: planStatus(next, plan?.paired ?? 0, teachers.length, today), badge: 0 },
    { id: "cycle" as const, status: cycleStatus(running ?? phase.latestEnded, running !== null, today), badge: 0 },
    { id: "scan" as const, status: scanLine, badge: 0 },
    {
      id: "approvals" as const,
      status: approvalsStatus(pending.length, creditTeachers),
      badge: pending.length + (credit?.waiting.length ?? 0),
    },
  ];
  const peopleCount = members ? members.length : null;

  return (
    <>
      <SiteHeader />
      <main className="wrap ld">
        <header className="ld-page-head">
          <p className="mono ld-eyebrow">Leadership</p>
          <h1>{school?.name ?? "Your school"}</h1>
          {demo ? <p className="ld-sm">{DEMO_DATE_NOTE}</p> : null}
          {cyclesError ? <p className="tch-error">Couldn’t load your school’s cycles.</p> : null}
        </header>

        <LeadershipTabs
          initial={initial}
          heads={heads}
          panels={{
            plan: <PlanPanel today={today} next={next} plan={plan} mix={mix} tookPartLatest={tookPartLatest} />,
            cycle: <CyclePanel {...cycleProps} />,
            scan: (
              <ScanPanel
                today={today}
                demo={demo}
                unavailable={scanUnavailable}
                scan={scanView}
                culture={culture}
                headline={headline?.headline ?? null}
                includesSynthetic={includesSynthetic}
              />
            ),
            approvals: (
              <ApprovalsPanel
                today={today}
                schoolId={schoolId}
                suggestions={suggestions}
                canTakeSuggestions={requestCycle(cycles, today) !== null}
                credit={credit}
              />
            ),
          }}
        />

        <nav className="ld-manage" aria-label="Manage">
          <span className="mono ld-eyebrow">Manage</span>
          <Link href="/admin/cycles">Cycles</Link>
          <Link href="/admin/pairings">Pairings</Link>
          <Link href="/admin/people">People{peopleCount !== null ? ` (${peopleCount})` : ""}</Link>
          <Link href="/admin/survey">Culture Scan</Link>
          <Link href="/admin/map">Full faculty map</Link>
        </nav>

        <p className="ld-cap ld-foot">
          Conversation records stay private to the pair: leadership sees counts, never what was said. A count under 5
          reads “fewer than 5”, and one that would leave fewer than 5 out reads “all but fewer than 5”.
        </p>
      </main>
    </>
  );
}
