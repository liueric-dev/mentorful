import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SiteHeader from "@/components/SiteHeader";
import FacultyMapClient from "./map/FacultyMapClient";
import AdminScanCard from "./AdminScanCard";
import LearningTotalsCard from "./LearningTotalsCard";
import CyclePicker from "./CyclePicker";
import { parseLearningTotals } from "@/lib/learning-record";
import { loadReportStats } from "@/lib/report/data";
import { cycleDateRange, cycleFromParam, cyclesNewestFirst } from "@/lib/cycles";
import {
  alignmentMetric,
  parseCompletionTotals,
  participationPercent,
  type Measure,
} from "@/lib/admin-metrics";
import {
  CONCERN_DOMAINS,
  STRENGTH_DOMAINS,
  DOMAIN_LABEL,
  ARCHETYPE_LABEL,
  TEACHING_STYLE,
  TEACHING_STYLES,
  domainsForTags,
  type TeachingStyle,
} from "@/lib/domains";

export const dynamic = "force-dynamic";

export const metadata = { title: "Admin" };

/**
 * Leadership dashboard.
 *
 * Every faculty read runs on the caller's SESSION client (anon key + cookies),
 * so 009/011's policies scope the page to the reader's own school. That
 * includes the CTE score: it comes from the report engine (loadReportStats),
 * which calls `culture_scan_aggregate()` on the same session for this school's
 * survey and gets dimension-level totals only, never rows, and only once the
 * database releases them (scripts 022, 023). `survey_responses` has no SELECT
 * policy by design; never read it from this page.
 *
 * Panels deliberately absent:
 *  - "Absent today" — no attendance data exists anywhere in the schema.
 *  - Previous-cycle comparison side by side. The lead picks one cycle at a
 *    time instead (`?cycle=`, task 30, C2); every cycle-scoped number follows
 *    the pick, and the roster, request and Culture Scan figures say they don't.
 */

type Row = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  department: string | null;
  teaching_style: string | null;
  archetype_id: string | null;
  strength_tags: unknown;
};

type CycleRow = {
  id: string;
  name: string;
  status: string | null;
  starts_at: string | null;
  ends_at: string | null;
  strategic_priority: string | null;
};

type Pair = {
  id: string;
  host_id: string;
  visitor_id: string;
  domain: string | null;
  strategic_tag: string | null;
};

function fullName(p: { first_name: string | null; last_name: string | null }) {
  return [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || "Unnamed";
}

/** Sorted count map → array, descending, with a stable tiebreak on label. */
function ranked(counts: Record<string, number>) {
  return Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ cycle?: string | string[] }>;
}) {
  const { cycle: cycleParam } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin");

  const { data: me } = await supabase
    .from("profiles")
    .select("id, school_id, role, first_name")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  // Authorization, not just authentication. RLS already scopes the DATA to
  // this reader's school; this stops a non-admin from seeing the page frame at
  // all, which is the check the old version was missing.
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

  const schoolId = me.school_id;

  // Everything that doesn't depend on the picked cycle, at once: each of these
  // is a round trip to Supabase, and run one after another they were most of
  // the page's time.
  const [{ data: school }, { data: cycleRows }, { data: people }, { count: pendingRequests }, report] =
    await Promise.all([
      supabase.from("schools").select("name").eq("id", schoolId).maybeSingle(),
      supabase
        .from("cycles")
        .select("id, name, status, starts_at, ends_at, strategic_priority")
        .eq("school_id", schoolId),
      // Colleagues through faculty_directory (031), not the profiles table.
      // Faculty = the school's teachers (040's role; C11, D8), as
      // Participation counts them; leads and is_demo decide nothing here.
      supabase
        .from("faculty_directory")
        .select("id, first_name, last_name, department, teaching_style, archetype_id, strength_tags")
        .eq("school_id", schoolId)
        .eq("role", "teacher")
        .order("department")
        .order("last_name"),
      // C3: requests waiting for this lead, any cycle (task 16).
      supabase
        .from("pairings")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId)
        .eq("status", "pending"),
      // CTE = the Culture Scan's efficacy dimension. Server-only,
      // aggregate-only; not by cycle.
      loadReportStats(schoolId),
    ]);

  // C2: the cycle in the address if it is one of this school's, else the
  // current one (task 31's rule). Only an id read back from the school's own
  // cycles ever reaches a query.
  const cycles = cyclesNewestFirst((cycleRows ?? []) as CycleRow[]);
  const cycle = cycleFromParam(cycles, cycleParam);

  // The cycle's figures, at once. Each is explained where it is used below.
  const [{ data: pairings }, { data: logCountRpc }, alignmentRpc, completionRpc, learningRpc] =
    await Promise.all([
      cycle
        ? supabase
            .from("pairings")
            .select("id, host_id, visitor_id, domain, strategic_tag")
            .eq("school_id", schoolId)
            .eq("cycle_id", cycle.id)
            .eq("status", "approved")
        : Promise.resolve({ data: [] as Pair[] }),
      supabase.rpc("conversation_log_count", { p_cycle: cycle ? cycle.id : null }),
      cycle ? supabase.rpc("strategic_alignment", { p_cycle: cycle.id }) : Promise.resolve(null),
      cycle ? supabase.rpc("completion_totals", { p_cycle: cycle.id }) : Promise.resolve(null),
      cycle ? supabase.rpc("professional_learning_totals", { p_cycle: cycle.id }) : Promise.resolve(null),
    ]);

  const faculty = (people ?? []) as Row[];
  const pairs = (pairings ?? []) as Pair[];
  const byId = new Map(faculty.map((p) => [p.id, p]));

  // --- metric strip --------------------------------------------------------
  // conversation_logs is pair-private (011): a direct SELECT returns zero rows
  // for an admin, by design. The count comes from conversation_log_count(),
  // the SECURITY DEFINER aggregate added in 014, which returns a number and
  // never content. Leadership sees that coaching is happening, never what was
  // said. If the function is missing the RPC errors and we fall back to the
  // rows we can actually read, which is the honest floor.
  const { data: logs } =
    typeof logCountRpc === "number"
      ? { data: null }
      : cycle
        ? await supabase.from("conversation_logs").select("id").eq("school_id", schoolId).eq("cycle_id", cycle.id)
        : await supabase.from("conversation_logs").select("id").eq("school_id", schoolId);
  const conversationCount =
    typeof logCountRpc === "number" ? logCountRpc : (logs ?? []).length;

  // D3, D7: the share of submitted records tagged with the cycle's priority,
  // from strategic_alignment() (028, redefined by 044), which returns totals
  // only and nulls them under 5 records (P1); since 044 it also nulls an
  // aligned count under 5 or with fewer than 5 not aligned (P17), which reads
  // "fewer than 5" or "all but fewer than 5". An error shows "n/a", never a
  // made-up number.
  const alignment = alignmentRpc
    ? alignmentMetric(alignmentRpc.data, Boolean(alignmentRpc.error))
    : alignmentMetric(undefined, false);

  // C5, D1: who hosted, visited, wrote a debrief and did all three, from
  // submitted records, school-wide and by department. completion_totals()
  // (029, redefined by 037) returns totals only: every count under 5 (P1),
  // every count with fewer than 5 left out, and a second cell where only one
  // in a column would be hidden (P14) are null, with the reason in "hidden";
  // the headcounts and visits are always shown. An error leaves the card out
  // and Visits at "n/a".
  const completion =
    completionRpc && !completionRpc.error ? parseCompletionTotals(completionRpc.data) : null;

  // H3: records, teacher-hours and teachers taking part in the cycle, from the
  // recorded visit and debrief times (043). Totals only; under 5 hidden (P1).
  const learning = learningRpc && !learningRpc.error ? parseLearningTotals(learningRpc.data) : null;

  const domainCounts: Record<string, number> = {};
  for (const d of CONCERN_DOMAINS) domainCounts[d] = 0;
  for (const p of pairs) if (p.domain && p.domain in domainCounts) domainCounts[p.domain]++;
  const domainsLogged = Object.values(domainCounts).filter((n) => n > 0).length;

  const cte =
    report.status === "ok" ? report.stats.dimensions.efficacy.mean : null;
  const cteN = report.status === "ok" ? report.stats.n : null;
  const cteSynthetic = report.status === "ok" ? report.includesSynthetic : false;
  const cteEmptyNote =
    report.status === "open" ? "scan open" : report.status === "below-floor" ? "below floor" : "no scan data";

  // --- faculty map ---------------------------------------------------------
  const mapUsers = faculty.map((p) => ({
    id: p.id,
    name: fullName(p),
    department: p.department,
    strengthTags: p.strength_tags,
    domains: domainsForTags(p.strength_tags).map((d) => DOMAIN_LABEL[d]),
    archetype: p.archetype_id ? ARCHETYPE_LABEL[p.archetype_id] : null,
    teachingStyle: p.teaching_style
      ? TEACHING_STYLE[p.teaching_style as TeachingStyle]?.label ?? null
      : null,
  }));
  const mapEdges = pairs.map((p) => ({
    id: p.id,
    source: p.host_id,
    target: p.visitor_id,
    label: (p.strategic_tag || p.domain || "").toString(),
  }));

  // --- department / strength-domain / archetype rollups --------------------
  const deptCounts: Record<string, number> = {};
  for (const p of faculty) deptCounts[p.department ?? "Unassigned"] = (deptCounts[p.department ?? "Unassigned"] ?? 0) + 1;

  // Set membership: a teacher strong in two domains is counted in both, so
  // these deliberately sum to more than the headcount.
  const strengthCounts: Record<string, number> = {};
  for (const d of STRENGTH_DOMAINS) strengthCounts[d] = 0;
  for (const p of faculty) for (const d of domainsForTags(p.strength_tags)) strengthCounts[d]++;

  const styleCounts: Record<string, number> = {};
  for (const s of TEACHING_STYLES) styleCounts[s] = 0;
  for (const p of faculty) {
    if (p.teaching_style && p.teaching_style in styleCounts) styleCounts[p.teaching_style]++;
  }

  const maxDomain = Math.max(1, ...CONCERN_DOMAINS.map((d) => domainCounts[d]));
  const maxStrength = Math.max(1, ...STRENGTH_DOMAINS.map((d) => strengthCounts[d]));
  const maxDept = Math.max(1, ...Object.values(deptCounts));

  return (
    <>
      <SiteHeader />
      <main className="wrap adm">
        <header className="adm-head">
          <div>
            <p className="mono adm-eyebrow">Leadership dashboard</p>
            <h1>{school?.name ?? "School"}</h1>
            <p className="adm-sub">
              {cycle ? (
                <>
                  {cycle.name} · <span className="adm-status">{cycle.status}</span>
                </>
              ) : (
                "No cycle found"
              )}
              {cycle?.strategic_priority ? <> · {cycle.strategic_priority}</> : null}
            </p>
            {cycle ? (
              <CyclePicker
                selected={cycle.id}
                cycles={cycles.map((c) => ({
                  id: c.id,
                  label: `${c.name} · ${c.status ?? "no status"} · ${cycleDateRange(c.starts_at, c.ends_at)}`,
                }))}
              />
            ) : null}
            <p className="adm-links">
              <Link href="/admin/cycles">Cycles</Link>
              {" · "}
              <Link href="/admin/pairings">Pairings · {pendingRequests ?? 0} waiting (all cycles)</Link>
              {" · "}
              <Link href="/admin/people">People</Link>
              {" · "}
              <Link href="/admin/survey">Culture Scan</Link>
            </p>
          </div>
        </header>

        {/* ---------------------------------------------------- metric strip */}
        <section className="adm-metrics" aria-label="Summary">
          <Metric
            label="Conversations"
            value={String(conversationCount)}
            note="logged, content stays private"
          />
          <Metric label="Active pairs" value={String(pairs.length)} note="approved this cycle" />
          <Metric
            label="Visits"
            value={completion ? String(completion.visits) : "n/a"}
            note="pairs with a submitted record"
          />
          <Metric label="Aligned to priority" value={alignment.value} note={alignment.note} />
          <Metric
            label="Domains logged"
            value={`${domainsLogged}/${CONCERN_DOMAINS.length}`}
            note={`of the ${CONCERN_DOMAINS.length} domains`}
          />
          <Metric
            label="CTE score"
            value={cte === null ? "n/a" : cte.toFixed(2)}
            note={
              cte === null
                ? cteEmptyNote
                : `efficacy · n=${cteN}${cteSynthetic ? " · demo" : ""} · school-wide`
            }
          />
        </section>

        {/* --------------------------------------------- participation (C5, D1) */}
        <section className="adm-card adm-part-card">
          <div className="adm-card-head">
            <h2>Participation</h2>
            <span className="mono adm-count">
              {completion ? `${completion.teachers} teachers · ` : ""}
              {cycle?.name ?? "No cycle"}
            </span>
          </div>
          {completion ? (
            <>
              <div className="adm-part">
                {PARTICIPATION.map(([key, label]) => (
                  <div key={key} className="adm-part-stat">
                    <span className="mono">{label}</span>
                    <b>{participationPercent(completion[key], completion.teachers, completion.hidden[key])}</b>
                    <span className="adm-metric-note">
                      {completion[key] === null
                        ? `of ${completion.teachers} teachers`
                        : `${completion[key]} of ${completion.teachers} teachers`}
                    </span>
                  </div>
                ))}
              </div>
              {completion.departments.length > 0 ? (
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th scope="col">Department</th>
                        <th scope="col">Teachers</th>
                        {PARTICIPATION.map(([key, label]) => (
                          <th key={key} scope="col">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {completion.departments.map((d) => (
                        <tr key={d.department}>
                          <th scope="row">{d.department}</th>
                          <td>{d.teachers}</td>
                          {PARTICIPATION.map(([key]) => (
                            <td key={key} className={d[key] === null ? "adm-hidden" : undefined}>
                              {participationPercent(d[key], d.teachers, d.hidden[key])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              <p className="adm-foot">
                Worked out from submitted records. Counts under 5, and counts where fewer than 5 people are
                left out, are hidden to protect privacy. Where only one count in a column would be hidden, a
                second one is too (“hidden”), so it can’t be worked out from the total.
              </p>
            </>
          ) : (
            <p className="adm-foot">
              {cycle ? "Participation isn’t available right now." : "No cycle to report on yet."}
            </p>
          )}
        </section>

        <LearningTotalsCard totals={learning} cycleName={cycle?.name ?? null} />

        <AdminScanCard report={report} />

        {/* -------------------------------------------------- faculty network */}
        <section className="adm-card adm-map-card">
          <div className="adm-card-head">
            <h2>Faculty network</h2>
            <span className="mono adm-count">
              {mapUsers.length} people on the roster · {mapEdges.length} pairs in {cycle?.name ?? "no cycle"}
            </span>
          </div>
          <div className="adm-map">
            {/* Keyed by cycle: picking a cycle no longer reloads the page, and the
                map lays itself out only when it mounts. */}
            <FacultyMapClient key={cycle?.id ?? "none"} users={mapUsers} edges={mapEdges} />
          </div>
        </section>

        {/* ------------------------------------------ what we're working on */}
        <div className="adm-grid">
          <section className="adm-card">
            <div className="adm-card-head">
              <h2>What we’re working on</h2>
              <span className="mono adm-count">{cycle?.name ?? "No cycle"}</span>
            </div>
            <ul className="adm-bars">
              {CONCERN_DOMAINS.map((d) => (
                <Bar
                  key={d}
                  label={DOMAIN_LABEL[d]}
                  value={domainCounts[d]}
                  max={maxDomain}
                  suffix="pairs"
                />
              ))}
            </ul>
            <p className="adm-foot">
              Each pair chose one domain to work in.
              {cycles.length === 1 ? " No previous cycle to compare against yet." : null}
            </p>
          </section>

          {/* -------------------------------------------- strength domains */}
          <section className="adm-card">
            <div className="adm-card-head">
              <h2>Strength domains</h2>
              <span className="mono adm-count">set membership · roster</span>
            </div>
            <ul className="adm-bars">
              {STRENGTH_DOMAINS.map((d) => (
                <Bar
                  key={d}
                  label={DOMAIN_LABEL[d]}
                  value={strengthCounts[d]}
                  max={maxStrength}
                  suffix="teachers"
                />
              ))}
            </ul>
            <p className="adm-foot">
              Most teachers are strong in more than one domain, so these add up to more than{" "}
              {faculty.length}. Membership only, with no ranking behind it.
            </p>
          </section>

          {/* ------------------------------------------------ by department */}
          <section className="adm-card">
            <div className="adm-card-head">
              <h2>By department</h2>
              <span className="mono adm-count">{faculty.length} on the roster</span>
            </div>
            <ul className="adm-bars">
              {ranked(deptCounts).map(([dept, n]) => (
                <Bar key={dept} label={dept} value={n} max={maxDept} suffix="" />
              ))}
            </ul>
          </section>

          {/* ------------------------------------------ teaching archetypes */}
          <section className="adm-card">
            <div className="adm-card-head">
              <h2>Teaching archetypes</h2>
              <span className="mono adm-count">{faculty.length} on the roster</span>
            </div>
            <ul className="adm-styles">
              {TEACHING_STYLES.map((s) => {
                const meta = TEACHING_STYLE[s as TeachingStyle];
                const n = styleCounts[s];
                const pct = faculty.length ? Math.round((n / faculty.length) * 100) : 0;
                return (
                  <li key={s}>
                    <div className="adm-style-top">
                      <b>{meta.label}</b>
                      <span className="mono">
                        {n} · {pct}%
                      </span>
                    </div>
                    <div className="adm-track">
                      <i style={{ width: `${pct}%` }} />
                    </div>
                    <span className="adm-tagline">{meta.tagline}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        {/* ------------------------------------------------- co-mentor pairs */}
        <section className="adm-card">
          <div className="adm-card-head">
            <h2>Co-mentor pairs</h2>
            <span className="mono adm-count">
              {pairs.length} pairs · {cycle?.name ?? "No cycle"}
            </span>
          </div>
          <p className="adm-lede">
            Shared-focus peer coaching: each pair works a domain both are already strong in,
            bringing different instincts to it.
          </p>
          <ul className="adm-pairs">
            {pairs.map((p) => {
              const host = byId.get(p.host_id);
              const visitor = byId.get(p.visitor_id);
              if (!host || !visitor) return null;
              const shared = domainsForTags(host.strength_tags).filter((d) =>
                domainsForTags(visitor.strength_tags).includes(d)
              );
              const ha = host.archetype_id ? ARCHETYPE_LABEL[host.archetype_id] : null;
              const va = visitor.archetype_id ? ARCHETYPE_LABEL[visitor.archetype_id] : null;
              const contrast = ha && va && ha !== va;
              return (
                <li key={p.id} className="adm-pair">
                  <div className="adm-pair-people">
                    <span>
                      <b>{fullName(host)}</b>
                      <em>{host.department}</em>
                    </span>
                    <span className="adm-pair-amp">with</span>
                    <span>
                      <b>{fullName(visitor)}</b>
                      <em>{visitor.department}</em>
                    </span>
                  </div>
                  <div className="adm-pair-meta">
                    {p.domain ? (
                      <span className="adm-chip">{DOMAIN_LABEL[p.domain] ?? p.domain}</span>
                    ) : null}
                    {shared.length > 0 ? (
                      <span className="adm-why">
                        both strong in {shared.map((d) => DOMAIN_LABEL[d]).join(" and ")}
                      </span>
                    ) : null}
                    {contrast ? (
                      <span className="adm-why adm-why-dim">
                        {ha} · {va}
                      </span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <p className="adm-note">
          Faculty shown here is demo data. Conversation logs stay private to the pair: leadership
          sees how many happened and in which domains, never what was said.
        </p>
      </main>
    </>
  );
}

/** The participation columns, in the order the spec names them. */
const PARTICIPATION: [Measure, string][] = [
  ["hosted", "Hosted"],
  ["visited", "Visited"],
  ["debrief", "Debrief"],
  ["complete", "Fully complete"],
];

function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="adm-metric">
      <span className="mono">{label}</span>
      <b>{value}</b>
      <span className="adm-metric-note">{note}</span>
    </div>
  );
}

function Bar({
  label,
  value,
  max,
  suffix,
}: {
  label: string;
  value: number;
  max: number;
  suffix: string;
}) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <li className="adm-bar">
      <div className="adm-bar-top">
        <span>{label}</span>
        <span className="mono">
          {value}
          {suffix ? ` ${suffix}` : ""}
        </span>
      </div>
      <div className="adm-track">
        <i style={{ width: `${pct}%` }} />
      </div>
    </li>
  );
}
