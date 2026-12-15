import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SiteHeader from "@/components/SiteHeader";
import { DEMO_DATE_NOTE, DEMO_SCHOOL_ID } from "@/lib/demo";
import { cyclePhase, leadToday } from "@/lib/cycle-phase";
import { parseSchoolThemes, type SchoolThemes } from "@/lib/school-themes";
import { loadLeadScans, type LeadScan } from "@/lib/report/data";
import { DIMENSIONS } from "@/lib/report/stats";
import { CREDIT_REQUEST_COLUMNS, leadCreditView, parseCreditRequests, type LeadCreditView } from "@/lib/pd-credit";
import {
  NOT_AVAILABLE,
  cultureView,
  cycleFigures,
  departmentMixing,
  paceView,
  parseDept,
  parsePace,
  parseTile,
  pickOpenTile,
  scanWindowView,
  strengthsView,
  tile1,
  tile2,
  tile3,
  tile4,
  tile5,
  unavailableText,
  type CultureView,
  type CycleEndView,
  type Figure,
  type Released,
  type RpcResult,
  type ScanWindowView,
  type TileId,
  type TileModel,
  type Unavailable,
} from "@/lib/lead-tiles";
import { Tile1View, Tile2View, Tile3View, Tile4View, Tile5View, TileStrip, type TileSpark } from "./LeadTileViews";

export const dynamic = "force-dynamic";

export const metadata = { title: "Admin" };

/**
 * The leadership page (requirement D9, task 47): five tiles, one per moment in a principal's year, that never
 * move, and the picked tile's view below (`?tile=1`…`5`; tile 1 also takes `?dept=`). Which tile is Now comes
 * from the cycles' dates (C13, src/lib/cycle-phase.ts); for the demo school "today" is DEMO_TODAY (M8). What each
 * tile says is worked out in src/lib/lead-tiles.ts.
 *
 * Every read runs on the caller's SESSION client, so RLS and each function's own gate scope the page to the
 * reader's school; they are asked in two rounds of parallel calls (the second needs the cycles and the open
 * survey). Conversation records stay pair-private: only counts come back (completion_totals, visit_pace,
 * professional_learning_totals, strategic_alignment, school_themes), and the Culture Scan only as
 * culture_scan_aggregate()'s totals. The one named read is tile 3's PD credit requests (task 48, H7): only what a
 * teacher chose to send (D4 loosened), never who didn't. A function not on the site yet (PGRST202) shows its tile's "not set up on
 * this site yet" line, so the page works before scripts 048-050 are applied.
 */

type CycleRow = {
  id: string;
  name: string;
  status: string | null;
  starts_at: string | null;
  ends_at: string | null;
  strategic_priority: string | null;
};

type Teacher = { id: string; first_name: string | null; last_name: string | null; department: string | null };
type PairingRow = { id: string; cycle_id: string | null; host_id: string; visitor_id: string };
type Member = { id: string; email: string | null };

type Rpc = { data: unknown; error: { code?: string; message: string } | null };

function rpcResult(r: Rpc): RpcResult {
  if (r.error) return { unavailable: r.error.code === "PGRST202" ? "not-set-up" : "error" };
  return { data: r.data };
}

/** A survey the database released, as tile 5 compares it. */
function released(scan: LeadScan | null): Released | null {
  if (!scan || !scan.load || scan.load.status !== "ok") return null;
  return { survey: scan.load.survey, closesAt: scan.survey.closes_at, stats: scan.load.stats };
}

/** completion_totals().visits from a call's answer, or null. */
function visitsOf(r: Rpc | null): number | null {
  const d = r && !r.error ? (r.data as { visits?: unknown } | null) : null;
  return typeof d?.visits === "number" ? d.visits : null;
}

const valueOf = (f: Figure) => (f.kind === "value" ? f.value : null);

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tile?: string | string[]; dept?: string | string[] }>;
}) {
  const { tile: tileParam, dept: deptParam } = await searchParams;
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

  // Round 1: everything that doesn't depend on which cycle or survey a tile is about.
  const [
    { data: school },
    { data: cycleRows, error: cyclesError },
    { data: teacherRows, error: teachersError },
    { data: pairingRows, error: pairingsError },
    { count: pendingCount },
    roster,
    scans,
    creditRead,
  ] = await Promise.all([
    supabase.from("schools").select("name").eq("id", schoolId).maybeSingle(),
    supabase
      .from("cycles")
      .select("id, name, status, starts_at, ends_at, strategic_priority")
      .eq("school_id", schoolId),
    // Faculty = the school's teachers (040's role; C11, D8), through faculty_directory (031).
    supabase
      .from("faculty_directory")
      .select("id, first_name, last_name, department")
      .eq("school_id", schoolId)
      .eq("role", "teacher"),
    // Every cycle's approved pairs: tile 1's mixing, and each cycle's pair count.
    supabase
      .from("pairings")
      .select("id, cycle_id, host_id, visitor_id")
      .eq("school_id", schoolId)
      .eq("status", "approved"),
    // C3: requests waiting for this lead, any cycle.
    supabase
      .from("pairings")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("status", "pending"),
    supabase.rpc("school_roster"),
    loadLeadScans(schoolId, now),
    // Tile 3: PD credit requests the school's teachers sent (H7, task 48; "lead reads school's requests", 051).
    // Any error (051 not on the site yet) leaves the section and its tag out.
    supabase.from("pd_credit_requests").select(CREDIT_REQUEST_COLUMNS).eq("school_id", schoolId),
  ]);

  const cycles = (cycleRows ?? []) as CycleRow[];
  const teachers = (teacherRows ?? []) as Teacher[];
  const pairings = (pairingRows ?? []) as PairingRow[];
  const members = roster.error ? null : ((roster.data ?? []) as Member[]);
  const pending = pendingCount ?? 0;

  const phase = cyclePhase(cycles, today);
  // Tile 3: the latest ended cycle and the two before it, oldest first.
  const endedThree = phase.ended.slice(0, 3).reverse();
  const paceCycle = phase.paceCycle;
  const openSurvey = "unavailable" in scans ? null : (scans.open?.survey ?? null);

  // Round 2: the cycle and survey figures, at once.
  const [paceRpc, figureRpcs, themesRpc, sentRpc, runningTotals] = await Promise.all([
    paceCycle ? supabase.rpc("visit_pace", { p_cycle: paceCycle.id }) : Promise.resolve(null),
    Promise.all(
      endedThree.map((c) =>
        Promise.all([
          supabase.rpc("completion_totals", { p_cycle: c.id }),
          supabase.rpc("professional_learning_totals", { p_cycle: c.id }),
          supabase.rpc("strategic_alignment", { p_cycle: c.id }),
        ]),
      ),
    ),
    phase.latestEnded ? supabase.rpc("school_themes", { p_cycle: phase.latestEnded.id }) : Promise.resolve(null),
    openSurvey ? supabase.rpc("survey_invitations_sent", { p_survey: openSurvey.id }) : Promise.resolve(null),
    // The running cycle's visits, for tile 2 when visit_pace() isn't on the site yet.
    phase.running ? supabase.rpc("completion_totals", { p_cycle: phase.running.id }) : Promise.resolve(null),
  ]);

  const pairsIn = (cycleId: string | undefined) => pairings.filter((p) => p.cycle_id === cycleId).length;

  // ---------------------------------------------------------------------------------------------- tile 1
  const oldestFirst = [...cycles].sort((a, b) =>
    (a.starts_at ?? "") < (b.starts_at ?? "") ? -1 : (a.starts_at ?? "") > (b.starts_at ?? "") ? 1 : 0,
  );
  const mix = departmentMixing(teachers, pairings, oldestFirst);
  const mixFailed = Boolean(teachersError || pairingsError);
  const t1: TileModel = mixFailed
    ? { id: 1, headline: "—", label: null, line: `Pairings ${NOT_AVAILABLE}`, now: phase.nowTile === 1, needs: null }
    : tile1({ mix, phase, cycleCount: cycles.length, nextPairs: pairsIn(phase.next?.id), pending });

  // ---------------------------------------------------------------------------------------------- tile 2
  const paceResult = paceRpc ? rpcResult(paceRpc as Rpc) : null;
  const pace =
    paceResult === null
      ? null
      : "unavailable" in paceResult
        ? paceResult
        : (parsePace(paceResult.data) ?? ({ unavailable: "error" } as Unavailable));
  const endedIndex = endedThree.findIndex((c) => c.id === paceCycle?.id);
  const pv = paceView({
    phase,
    today,
    pace,
    fallbackPairs: pairsIn(paceCycle?.id),
    fallbackVisits: phase.running
      ? visitsOf(runningTotals as Rpc | null)
      : endedIndex >= 0
        ? visitsOf(figureRpcs[endedIndex][0] as Rpc)
        : null,
  });
  const t2 = tile2(pv, phase, pending);

  // ---------------------------------------------------------------------------------------------- tile 3
  let themes: SchoolThemes | Unavailable | null = null;
  if (themesRpc) {
    const r = rpcResult(themesRpc as Rpc);
    themes = "unavailable" in r ? r : (parseSchoolThemes(r.data) ?? { unavailable: "error" });
  }
  const endView: CycleEndView = endedThree.length
    ? {
        kind: "cycles",
        cycles: endedThree.map((c, i) =>
          cycleFigures(
            c,
            rpcResult(figureRpcs[i][0] as Rpc),
            rpcResult(figureRpcs[i][1] as Rpc),
            rpcResult(figureRpcs[i][2] as Rpc),
          ),
        ),
        strengths: strengthsView(themes),
      }
    : { kind: "none-ended", running: phase.running };
  const credit: LeadCreditView | null = creditRead.error ? null : leadCreditView(parseCreditRequests(creditRead.data));
  const t3 = tile3(endView, phase, credit ? credit.waiting.length : null);

  // ---------------------------------------------------------------------------------------------- tiles 4 and 5
  let scanView: ScanWindowView | null = null;
  let culture: CultureView | null = null;
  let includesSynthetic = false;
  let t4: TileModel;
  let t5: TileModel;
  if ("unavailable" in scans) {
    const text = unavailableText(scans);
    t4 = { id: 4, headline: "Culture Scan", label: null, line: text, now: false, needs: null };
    t5 = { id: 5, headline: "Culture Scan", label: null, line: text, now: false, needs: null };
  } else {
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
    t4 = tile4(scanView, demo);

    const latest = released(scans.latest);
    const previous = latest ? released(scans.previous) : null;
    const floorFrom = (s: LeadScan | null) => (s && !("unavailable" in s.counts) ? s.counts.floor : null);
    culture = cultureView({
      latest,
      previous,
      earlierNotReleased: latest && scans.previous && !previous ? scans.previous.survey.wave : null,
      floor: floorFrom(scans.open) ?? floorFrom(scans.latest),
    });
    t5 = tile5(culture, now);
    const synth = (s: LeadScan | null) => s?.load?.status === "ok" && s.load.includesSynthetic;
    includesSynthetic = synth(scans.latest) || (culture.kind === "compare" && synth(scans.previous));
  }

  const tiles = [t1, t2, t3, t4, t5];
  const picked: TileId = parseTile(tileParam) ?? pickOpenTile(tiles);

  // ---------------------------------------------------------------------------------------------- small charts
  const sparks: Record<TileId, TileSpark> = {
    1:
      !mixFailed && mix.perCycle.length
        ? { kind: "bars", values: mix.perCycle.slice(-3).map((c) => ({ label: c.name, value: c.across })) }
        : { kind: "none" },
    2:
      pv.kind === "cycle" && !("unavailable" in pv.line)
        ? { kind: "line", levels: pv.line.weeks.map((w) => w.level), max: Math.max(pv.pairs, 1) }
        : { kind: "none" },
    3:
      endView.kind === "cycles"
        ? { kind: "bars", values: endView.cycles.map((c) => ({ label: c.cycle.name, value: valueOf(c.visits) })) }
        : { kind: "none" },
    4:
      scanView?.kind === "open" && !("unavailable" in scanView.counts)
        ? { kind: "progress", value: scanView.counts.n, of: scanView.counts.floor }
        : { kind: "none" },
    5:
      culture?.kind === "compare"
        ? { kind: "dots", rows: culture.comparison.changes.map((c) => ({ earlier: c.earlier, later: c.later })) }
        : culture?.kind === "one"
          ? {
              kind: "dots",
              rows: DIMENSIONS.map((d) => ({ earlier: null, later: culture.latest.stats.dimensions[d].mean })),
            }
          : { kind: "none" },
  };

  const people = members ? members.length : null;
  const notAvailable = "unavailable" in scans ? unavailableText(scans) : undefined;

  return (
    <>
      <SiteHeader />
      <main className="wrap adm lt">
        <header className="adm-head lt-head">
          <p className="mono adm-eyebrow">Leadership dashboard</p>
          <h1>{school?.name ?? "Your school"}</h1>
          {demo ? <p className="lt-demo-date">{DEMO_DATE_NOTE}</p> : null}
          {cyclesError ? <p className="tch-error">Couldn’t load your school’s cycles.</p> : null}
        </header>

        <TileStrip tiles={tiles} sparks={sparks} picked={picked} />

        <section className="adm-card lt-view">
          {picked === 1 ? (
            mixFailed ? (
              <p className="lt-empty">The pairings {NOT_AVAILABLE}.</p>
            ) : (
              <Tile1View mix={mix} focus={parseDept(deptParam, mix)} hasCycles={cycles.length > 0} />
            )
          ) : picked === 2 ? (
            <Tile2View view={pv} pending={pending} />
          ) : picked === 3 ? (
            <Tile3View view={endView} credit={credit} schoolId={schoolId} />
          ) : picked === 4 ? (
            <Tile4View view={scanView} demo={demo} unavailable={notAvailable} />
          ) : (
            <Tile5View view={culture} includesSynthetic={includesSynthetic} unavailable={notAvailable} />
          )}
        </section>

        <nav className="lt-manage" aria-label="Manage">
          <span className="mono lt-muted">Manage</span>
          <Link href="/admin/cycles">Cycles</Link>
          <Link href="/admin/pairings">Pairings ({pending} waiting)</Link>
          <Link href="/admin/people">People{people !== null ? ` (${people})` : ""}</Link>
          <Link href="/admin/survey">Culture Scan</Link>
          <Link href="/admin/map">Full faculty map</Link>
        </nav>

        <p className="adm-note">
          Conversation records stay private to the pair: leadership sees counts, never what was said. A count under
          5 reads “fewer than 5”, and one that would leave fewer than 5 out reads “all but fewer than 5”.
        </p>
      </main>
    </>
  );
}
