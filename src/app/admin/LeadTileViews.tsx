import Link from "next/link";
import { cycleDateRange, showCycleDate } from "@/lib/cycles";
import {
  TILE_IDS,
  TILE_MOMENT,
  TILE_QUESTION,
  departmentFocus,
  evenPace,
  unavailableText,
  type CultureView,
  type CycleEndView,
  type CycleFigures,
  type Figure,
  type Mixing,
  type PaceView,
  type ScanWindowView,
  type TileId,
  type TileModel,
} from "@/lib/lead-tiles";
import { DIMENSION_LABEL, EFFICACY_FIRST, SCALE_MAX, SCALE_MIN, type Dimension } from "@/lib/report/stats";
import { firstName, requestSummary, showCreditDate, type CreditRequest, type LeadCreditView } from "@/lib/pd-credit";
import CreditRecordsTable from "@/components/CreditRecordsTable";
import CreditDecision from "./CreditDecision";

/**
 * The leadership page's tiles and views (task 47, D9). Server components only: every chart is SVG or plain
 * markup drawn here, every control a link (`?tile=`, `?dept=`), so the page needs no client JavaScript, except
 * tile 3's Approve / Return on a PD credit request (task 48, CreditDecision.tsx), which keeps a typed note.
 * The models come from src/lib/lead-tiles.ts, which `npm test` covers.
 */

// ------------------------------------------------------------------------------------------------ the strip

/** What each tile's small chart draws, worked out by the page. */
export type TileSpark =
  | { kind: "bars"; values: { label: string; value: number | null }[] }
  | { kind: "line"; levels: number[]; max: number }
  | { kind: "progress"; value: number; of: number }
  | { kind: "dots"; rows: { earlier: number | null; later: number }[] }
  | { kind: "none" };

export function TileStrip({
  tiles,
  sparks,
  picked,
}: {
  tiles: TileModel[];
  sparks: Record<TileId, TileSpark>;
  picked: TileId;
}) {
  return (
    <nav className="lt-tiles" aria-label="Moments in a principal’s year">
      {TILE_IDS.map((id) => {
        const t = tiles.find((x) => x.id === id) as TileModel;
        return (
          <Link
            key={id}
            href={`/admin?tile=${id}`}
            className="lt-tile"
            aria-current={picked === id ? "true" : undefined}
            scroll={false}
          >
            <span className="lt-tile-top">
              <span className="mono lt-moment">
                {id} · {TILE_MOMENT[id]}
              </span>
              <span className="lt-tags">
                {t.now ? <span className="lt-tag lt-tag-now">Now</span> : null}
                {t.needs ? <span className="lt-tag lt-tag-needs">Needs you · {t.needs}</span> : null}
              </span>
            </span>
            <span className="lt-q">{TILE_QUESTION[id]}</span>
            <span className="lt-headline">{t.headline}</span>
            {t.label ? <span className="lt-label">{t.label}</span> : null}
            <Spark spark={sparks[id]} />
            {t.line ? <span className="lt-line">{t.line}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

function Spark({ spark }: { spark: TileSpark }) {
  const W = 160;
  const H = 34;
  if (spark.kind === "none") return <span className="lt-spark lt-spark-empty" aria-hidden="true" />;
  if (spark.kind === "progress") {
    const share = spark.of > 0 ? Math.min(spark.value / spark.of, 1) : 0;
    return (
      <span className="lt-spark lt-spark-progress" aria-hidden="true">
        <i style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
    );
  }
  if (spark.kind === "bars") {
    const max = Math.max(1, ...spark.values.map((v) => v.value ?? 0));
    const bw = 22;
    const gap = 10;
    return (
      <svg className="lt-spark" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" preserveAspectRatio="xMinYMid meet">
        {spark.values.map((v, i) => {
          const h = v.value === null ? 2 : Math.max(2, (v.value / max) * (H - 4));
          const last = i === spark.values.length - 1;
          return (
            <rect
              key={i}
              x={i * (bw + gap)}
              y={H - h}
              width={bw}
              height={h}
              rx={2}
              className={v.value === null ? "lt-spark-hidden" : last ? "lt-spark-strong" : "lt-spark-soft"}
            />
          );
        })}
      </svg>
    );
  }
  if (spark.kind === "line") {
    const n = spark.levels.length;
    if (n < 2) return <span className="lt-spark lt-spark-empty" aria-hidden="true" />;
    const x = (i: number) => (i / (n - 1)) * (W - 4) + 2;
    const y = (v: number) => H - 2 - (spark.max > 0 ? (v / spark.max) * (H - 6) : 0);
    let d = `M${x(0)},${y(spark.levels[0])}`;
    for (let i = 1; i < n; i++) d += ` H${x(i)} V${y(spark.levels[i])}`;
    return (
      <svg className="lt-spark" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" preserveAspectRatio="none">
        <line x1={x(0)} y1={y(0)} x2={x(n - 1)} y2={y(spark.max)} className="lt-spark-even" />
        <path d={d} className="lt-spark-path" />
      </svg>
    );
  }
  // dots: each dimension on the 1-6 scale, earlier hollow and later filled
  const sx = (v: number) => 4 + ((v - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * (W - 8);
  const rowH = H / spark.rows.length;
  return (
    <svg className="lt-spark" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" preserveAspectRatio="none">
      {spark.rows.map((r, i) => {
        const cy = rowH * i + rowH / 2;
        return (
          <g key={i}>
            <line x1={4} x2={W - 4} y1={cy} y2={cy} className="lt-spark-rule" />
            {r.earlier !== null ? <circle cx={sx(r.earlier)} cy={cy} r={2.6} className="lt-spark-earlier" /> : null}
            <circle cx={sx(r.later)} cy={cy} r={2.6} className="lt-spark-later" />
          </g>
        );
      })}
    </svg>
  );
}

// ------------------------------------------------------------------------------------------------ shared

function ViewHead({ id, sub }: { id: TileId; sub?: string | null }) {
  return (
    <div className="lt-view-head">
      <p className="mono lt-moment">
        {id} · {TILE_MOMENT[id]}
      </p>
      <h2>{TILE_QUESTION[id]}</h2>
      {sub ? <p className="adm-lede lt-view-sub">{sub}</p> : null}
    </div>
  );
}

function Actions({ children }: { children: React.ReactNode }) {
  return <p className="lt-actions">{children}</p>;
}

// ------------------------------------------------------------------------------------------------ tile 1

const DEPT_W = 460;
const DEPT_H = 340;

/** Departments around a circle, sized by teachers; a line per department pair that has worked together. */
function DepartmentGraph({ mix, focus }: { mix: Mixing; focus: string | null }) {
  const cx = DEPT_W / 2;
  const cy = DEPT_H / 2;
  const R = 120;
  const n = mix.departments.length;
  // Alphabetical around the circle, so a department keeps its place whatever its size.
  const names = mix.departments.map((d) => d.name).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const pos = new Map(
    names.map((name, i) => {
      const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
      return [name, { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a), a }];
    }),
  );
  const maxT = Math.max(1, ...mix.departments.map((d) => d.teachers));
  const radius = (t: number) => 7 + 15 * Math.sqrt(t / maxT);
  const maxPairs = Math.max(1, ...mix.edges.map((e) => e.pairs));
  const teachers = new Map(mix.departments.map((d) => [d.name, d.teachers]));

  return (
    <svg
      className="lt-dept-graph"
      viewBox={`0 0 ${DEPT_W} ${DEPT_H}`}
      role="img"
      aria-label={`${n} departments; ${mix.edges.length} department pairs have worked together, ${mix.never.length} never have.`}
    >
      {mix.edges.map((e) => {
        const a = pos.get(e.a);
        const b = pos.get(e.b);
        if (!a || !b) return null;
        const on = focus !== null && (e.a === focus || e.b === focus);
        const cls = focus === null ? "lt-edge" : on ? "lt-edge lt-edge-on" : "lt-edge lt-edge-off";
        return (
          <line
            key={`${e.a}|${e.b}`}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            className={cls}
            strokeWidth={1.2 + 5 * (e.pairs / maxPairs)}
          >
            <title>{`${e.a} and ${e.b}: ${e.pairs} ${e.pairs === 1 ? "pair" : "pairs"}`}</title>
          </line>
        );
      })}
      {names.map((name) => {
        const p = pos.get(name) as { x: number; y: number; a: number };
        const t = teachers.get(name) ?? 0;
        const r = radius(t);
        const lx = p.x + Math.cos(p.a) * (r + 8);
        const ly = p.y + Math.sin(p.a) * (r + 8);
        const anchor = Math.abs(Math.cos(p.a)) < 0.3 ? "middle" : Math.cos(p.a) > 0 ? "start" : "end";
        const dy = Math.abs(Math.cos(p.a)) < 0.3 ? (Math.sin(p.a) > 0 ? 12 : -4) : 4;
        const cls = focus === name ? "lt-node lt-node-on" : focus === null ? "lt-node" : "lt-node lt-node-off";
        return (
          <g key={name}>
            <circle cx={p.x} cy={p.y} r={r} className={cls}>
              <title>{`${name}: ${t} ${t === 1 ? "teacher" : "teachers"}`}</title>
            </circle>
            <text x={lx} y={ly + dy} textAnchor={anchor} className="lt-node-label">
              {name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function Tile1View({
  mix,
  focus,
  hasCycles,
}: {
  mix: Mixing;
  focus: string | null;
  hasCycles: boolean;
}) {
  const f = focus ? departmentFocus(mix, focus) : null;
  const unpaired = mix.unpaired.length;
  return (
    <>
      <ViewHead
        id={1}
        sub="Which departments have worked together across every cycle’s approved pairs. Pairs and names aren’t private: the faculty map shows them too."
      />
      {!mix.ready ? (
        <p className="lt-empty">
          {mix.departments.length < 2
            ? "Mixing shows once at least two departments have teachers."
            : `Mixing shows once departments are set: ${mix.unassigned} of ${mix.teachers} teachers have none.`}{" "}
          <Link href="/admin/people">Set departments on People</Link>
        </p>
      ) : (
        <>
          <div className="lt-dept">
            <DepartmentGraph mix={mix} focus={f ? f.name : null} />
            <div className="lt-dept-side">
              <p className="mono lt-small-head">Pick a department</p>
              <ul className="lt-chips">
                {[...mix.departments]
                  .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
                  .map((d) => (
                    <li key={d.name}>
                      <Link
                        href={f?.name === d.name ? "/admin?tile=1" : `/admin?tile=1&dept=${encodeURIComponent(d.name)}`}
                        className="lt-chip"
                        aria-current={f?.name === d.name ? "true" : undefined}
                        scroll={false}
                      >
                        {d.name} <span className="mono">{d.teachers}</span>
                      </Link>
                    </li>
                  ))}
              </ul>
              {f ? (
                <div className="lt-focus">
                  <h3>{f.name}</h3>
                  <p className="lt-focus-sub">
                    {f.teachers} {f.teachers === 1 ? "teacher" : "teachers"} · {f.inside}{" "}
                    {f.inside === 1 ? "pair" : "pairs"} inside the department
                  </p>
                  <p className="mono lt-small-head">Never paired with</p>
                  {f.never.length ? (
                    <ul className="lt-chips">
                      {f.never.map((d) => (
                        <li key={d}>
                          <span className="lt-chip lt-chip-never">{d}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="lt-focus-sub">Every other department, at least once.</p>
                  )}
                  {f.often.length ? (
                    <>
                      <p className="mono lt-small-head">Most often with</p>
                      <ul className="lt-plain">
                        {f.often.map((o) => (
                          <li key={o.name}>
                            {o.name} · {o.pairs} {o.pairs === 1 ? "pair" : "pairs"}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : (
                <p className="lt-focus-sub">Pick one to see its lines and the departments it has never worked with.</p>
              )}
            </div>
          </div>

          <div className="lt-split">
            <div>
              <h3 className="lt-h3">Pairs across departments, by cycle</h3>
              {mix.perCycle.length ? (
                <ul className="adm-bars">
                  {mix.perCycle.map((c) => (
                    <li key={c.cycleId} className="adm-bar">
                      <div className="adm-bar-top">
                        <span>{c.name}</span>
                        <span className="mono">
                          {c.across} of {c.total}
                        </span>
                      </div>
                      <div className="adm-track">
                        <i style={{ width: `${c.total ? Math.round((c.across / c.total) * 100) : 0}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="lt-focus-sub">No pairs approved yet.</p>
              )}
            </div>
            <div>
              <h3 className="lt-h3">
                Never paired <span className="mono lt-muted">{mix.never.length}</span>
              </h3>
              {mix.never.length ? (
                <ul className="lt-chips">
                  {mix.never.map(([a, b]) => (
                    <li key={`${a}|${b}`}>
                      <span className="lt-chip lt-chip-never">
                        {a} – {b}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="lt-focus-sub">Every pair of departments has worked together.</p>
              )}
            </div>
          </div>
        </>
      )}

      <Actions>
        <Link href="/admin/pairings">
          {unpaired} {unpaired === 1 ? "teacher isn’t" : "teachers aren’t"} in any pairing yet
        </Link>
        <Link href="/admin/cycles" className="lt-button">
          {hasCycles ? "Plan the next cycle" : "Create your first cycle"}
        </Link>
      </Actions>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ tile 2

const PACE_W = 640;
const PACE_H = 220;
const PAD = { l: 34, r: 12, t: 12, b: 28 };

function PaceChart({ view }: { view: Extract<PaceView, { kind: "cycle" }> }) {
  if ("unavailable" in view.line) return null;
  const { weeks, flats } = view.line;
  const n = weeks.length;
  const max = Math.max(view.pairs, 5);
  const iw = PACE_W - PAD.l - PAD.r;
  const ih = PACE_H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (n > 1 ? (i / (n - 1)) * iw : iw / 2);
  const y = (v: number) => PAD.t + ih - (v / max) * ih;
  const idx = new Map(weeks.map((w, i) => [w.week, i]));

  let d = `M${x(0)},${y(weeks[0]?.level ?? 0)}`;
  for (let i = 1; i < n; i++) d += ` H${x(i)} V${y(weeks[i].level)}`;

  const c = view.cycle;
  const even = weeks.map((w, i) => `${x(i)},${y(evenPace(view.pairs, c.starts_at, c.ends_at, w.week) ?? 0)}`).join(" ");
  const step = max <= 10 ? 5 : max <= 60 ? 10 : 20;
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  const months = weeks
    .map((w, i) => ({ i, w: w.week }))
    .filter(({ w }, i) => i === 0 || w.slice(5, 7) !== weeks[i - 1].week.slice(5, 7));

  return (
    <svg
      className="lt-pace"
      viewBox={`0 0 ${PACE_W} ${PACE_H}`}
      role="img"
      aria-label={`Visits by week, in steps of 5: ${view.visits} of ${view.pairs} pairs by the end.`}
    >
      {flats.map((f) => {
        const i = idx.get(f.from) ?? 0;
        const j = i + f.weeks - 1;
        return (
          <rect
            key={f.from}
            x={x(i)}
            y={PAD.t}
            width={Math.max(x(j) - x(i), 2)}
            height={ih}
            className="lt-pace-flat"
          />
        );
      })}
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.l} x2={PACE_W - PAD.r} y1={y(t)} y2={y(t)} className="lt-pace-grid" />
          <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" className="lt-pace-tick">
            {t}
          </text>
        </g>
      ))}
      <line x1={PAD.l} x2={PACE_W - PAD.r} y1={y(view.pairs)} y2={y(view.pairs)} className="lt-pace-all" />
      <text x={PACE_W - PAD.r} y={y(view.pairs) - 4} textAnchor="end" className="lt-pace-tick">
        {view.pairs} pairs
      </text>
      <polyline points={even} className="lt-pace-even" />
      <path d={d} className="lt-pace-line" />
      {months.map(({ i, w }) => (
        <text key={w} x={x(i)} y={PACE_H - 8} className="lt-pace-tick">
          {new Date(`${w}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })}
        </text>
      ))}
    </svg>
  );
}

export function Tile2View({ view, pending }: { view: PaceView; pending: number }) {
  if (view.kind === "no-cycle") {
    return (
      <>
        <ViewHead id={2} />
        <p className="lt-empty">No cycle yet. Pace shows once a cycle starts.</p>
        <Actions>
          <Link href="/admin/cycles" className="lt-button">
            Create a cycle
          </Link>
        </Actions>
      </>
    );
  }
  const c = view.cycle;
  const status = view.ended
    ? `${c.name} ended ${showCycleDate(c.ends_at) ?? ""}`.trim()
    : view.behind === null
      ? `${c.name} is running`
      : view.behind > 0
        ? `${view.behind} behind an even pace`
        : "On an even pace";
  return (
    <>
      <ViewHead id={2} sub={`${c.name} · ${cycleDateRange(c.starts_at, c.ends_at)}`} />
      <div className="lt-big">
        <b>
          {view.visits} of {view.pairs}
        </b>
        <span>pairs have had a visit · {status}</span>
      </div>
      {"unavailable" in view.line ? (
        <p className="lt-empty">The weekly line is {unavailableText(view.line)}.</p>
      ) : (
        <>
          <PaceChart view={view} />
          <p className="lt-legend">
            <span className="lt-key lt-key-line" /> visits, by the week each record was submitted
            <span className="lt-key lt-key-even" /> an even pace
            {view.line.flats.length ? (
              <>
                <span className="lt-key lt-key-flat" /> three weeks or more with no step
              </>
            ) : null}
          </p>
          {view.line.flatText ? <p className="lt-note-strong">{view.line.flatText}</p> : null}
          <p className="adm-foot">
            The line moves in steps of 5, so no step points to one pair. The count above is exact.
          </p>
        </>
      )}
      <div className="lt-waiting">
        <h3 className="lt-h3">Waiting for you</h3>
        {pending > 0 ? (
          <Link href="/admin/pairings">
            {pending} pairing {pending === 1 ? "request" : "requests"} to approve or reject
          </Link>
        ) : (
          <p className="lt-focus-sub">No pairing requests are waiting.</p>
        )}
      </div>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ tile 3

function FigureBars({ title, rows, note }: { title: string; rows: { label: string; fig: Figure }[]; note?: string }) {
  const max = Math.max(1, ...rows.map((r) => (r.fig.kind === "value" ? r.fig.value : 0)));
  return (
    <section className="lt-fig">
      <h3 className="lt-h3">{title}</h3>
      <ul className="adm-bars">
        {rows.map((r, i) => (
          <li key={i} className="adm-bar">
            <div className="adm-bar-top">
              <span>{r.label}</span>
              <span className={r.fig.kind === "value" ? "lt-fig-value" : "mono lt-muted"}>{r.fig.text}</span>
            </div>
            <div className="adm-track">
              {r.fig.kind === "value" ? (
                <i style={{ width: `${Math.round((r.fig.value / max) * 100)}%` }} />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {note ? <p className="adm-foot">{note}</p> : null}
    </section>
  );
}

function CreditSummary({ q, schoolId, when }: { q: CreditRequest; schoolId: string; when: string }) {
  return (
    <summary>
      <span className="pd-req-who">
        <b>{q.teacher_name}</b>
        {q.department ? ` · ${q.department}` : ""}
      </span>
      <span className="pd-req-what">{requestSummary(q)}</span>
      <span className="pd-req-when">{when || showCreditDate(q.sent_at, schoolId)}</span>
    </summary>
  );
}

/**
 * Tile 3's PD credit requests (H7, task 48): those waiting, oldest first, each opening to what the teacher sent and
 * Approve / Return; then, closed, the decided ones, newest first (the list the lead gives the district). Nothing
 * about teachers who haven't sent (D4). Shown only when the requests could be read (script 051 on the site).
 */
function CreditRequests({ credit, schoolId }: { credit: LeadCreditView; schoolId: string }) {
  const n = credit.waiting.length;
  return (
    <section className="pd-lead" aria-label="PD credit requests">
      <h3 className="lt-h3">{n ? `${n} credit ${n === 1 ? "request" : "requests"} waiting` : "No credit requests waiting"}</h3>
      <p className="lt-focus-sub">Only teachers who chose to send their hours appear here.</p>
      {credit.waiting.map((q) => (
        <details key={q.id} className="pd-req">
          <CreditSummary q={q} schoolId={schoolId} when={`sent ${showCreditDate(q.sent_at, schoolId)}`} />
          <div className="pd-req-body">
            <CreditRecordsTable records={q.records} you={false} />
            <p className="pd-req-sent">
              What {firstName(q.teacher_name)} sent: dates, times and minutes only. Never what was written.
            </p>
            <CreditDecision requestId={q.id} />
          </div>
        </details>
      ))}
      {credit.decided.length ? (
        <details className="pd-decided">
          <summary>Decided ({credit.decided.length})</summary>
          {credit.decided.map((q) => (
            <details key={q.id} className="pd-req">
              <CreditSummary
                q={q}
                schoolId={schoolId}
                when={`${q.status === "approved" ? "Approved" : "Returned"} by ${q.decided_by_name ?? "a lead"} on ${showCreditDate(q.decided_at, schoolId)}`}
              />
              <div className="pd-req-body">
                <p>Sent {showCreditDate(q.sent_at, schoolId)}.</p>
                {q.note ? <p className="pd-note">“{q.note}”</p> : null}
                <CreditRecordsTable records={q.records} you={false} />
              </div>
            </details>
          ))}
        </details>
      ) : null}
    </section>
  );
}

export function Tile3View({
  view,
  credit = null,
  schoolId = "",
}: {
  view: CycleEndView;
  credit?: LeadCreditView | null;
  schoolId?: string;
}) {
  const requests = credit && (credit.waiting.length || credit.decided.length) ? (
    <CreditRequests credit={credit} schoolId={schoolId} />
  ) : null;
  if (view.kind === "none-ended") {
    const end = view.running ? showCycleDate(view.running.ends_at) : null;
    return (
      <>
        <ViewHead id={3} />
        {requests}
        <p className="lt-empty">
          No cycle has ended yet.{view.running && end ? ` ${view.running.name} ends ${end}.` : ""}
        </p>
      </>
    );
  }
  const latest = view.cycles[view.cycles.length - 1];
  const rows = (pick: (f: CycleFigures) => Figure) =>
    view.cycles.map((c) => ({ label: c.cycle.name, fig: pick(c) }));
  return (
    <>
      <ViewHead
        id={3}
        sub={`${latest.cycle.name}, ${cycleDateRange(latest.cycle.starts_at, latest.cycle.ends_at)}${
          view.cycles.length > 1 ? `, with the ${view.cycles.length === 2 ? "cycle" : "two cycles"} before it` : ""
        }.`}
      />
      {requests}
      <div className="lt-figs">
        <FigureBars title="Visits" rows={rows((c) => c.visits)} />
        <FigureBars
          title="Teachers taking part"
          rows={rows((c) => c.takingPart)}
          note="Counts, not percentages: the roster at the time isn’t stored."
        />
        <FigureBars title="Hours of peer learning" rows={rows((c) => c.hours)} />
        <FigureBars
          title="Records on the cycle’s priority"
          rows={view.cycles.map((c) => ({
            label: c.priorityName ? `${c.cycle.name} · ${c.priorityName}` : c.cycle.name,
            fig: c.priority,
          }))}
        />
      </div>
      <section className="lt-strengths">
        <h3 className="lt-h3">What teachers noticed in each other · {latest.cycle.name}</h3>
        {view.strengths.kind === "none" ? (
          <p className="lt-focus-sub">Strengths are {view.strengths.text}.</p>
        ) : view.strengths.kind === "few" ? (
          <p className="lt-focus-sub">Fewer than 5 records were submitted, so no strengths are shown.</p>
        ) : (
          <>
            <ul className="lt-chips">
              {view.strengths.shown.map((s) => (
                <li key={s.tag}>
                  <span className="lt-chip">
                    {s.tag} <span className="mono">{s.count}</span>
                  </span>
                </li>
              ))}
            </ul>
            {view.strengths.otherLine ? <p className="lt-focus-sub">{view.strengths.otherLine}</p> : null}
          </>
        )}
      </section>
      <Actions>
        <Link href="/admin/cycles" className="lt-button">
          Plan the next cycle
        </Link>
      </Actions>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ tile 4

function closeDate(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function Tile4View({ view, demo, unavailable }: { view: ScanWindowView | null; demo: boolean; unavailable?: string }) {
  if (!view) {
    return (
      <>
        <ViewHead id={4} />
        <p className="lt-empty">The Culture Scan {unavailable ?? "isn’t available right now"}.</p>
      </>
    );
  }
  if (view.kind === "none") {
    return (
      <>
        <ViewHead id={4} />
        <p className="lt-empty">Your school has no Culture Scan yet.</p>
        <Actions>
          <Link href="/admin/survey" className="lt-button">
            Start one
          </Link>
        </Actions>
      </>
    );
  }
  if (view.kind === "closed") {
    const { survey, counts } = view.lastClosed;
    const wave = survey.wave === null ? "The last scan" : `Wave ${survey.wave}`;
    return (
      <>
        <ViewHead id={4} sub="No scan is open." />
        <p className="lt-empty">
          {"unavailable" in counts
            ? `${wave}’s count is ${unavailableText(counts)}.`
            : counts.status === "below-floor"
              ? `${wave} closed with ${counts.n} answers; it needed ${counts.floor}, so there is no report.`
              : `${wave} closed with ${counts.n} of ${counts.headcount} answering.`}
        </p>
        <Actions>
          <Link href="/admin/survey" className="lt-button">
            Start the next wave
          </Link>
        </Actions>
      </>
    );
  }

  const { survey, counts, notSent, withEmail, sent, closesInDays, last } = view;
  const waveName = survey.wave === null ? "The Culture Scan" : `Wave ${survey.wave}`;
  const closes = closeDate(survey.closes_at);
  return (
    <>
      <ViewHead
        id={4}
        sub={`${waveName} is open${closes ? `, closing ${closes}` : ", with no close date"}. Answers are anonymous; only the count shows until it closes.`}
      />
      {"unavailable" in counts ? (
        <p className="lt-empty">The answer count is {unavailableText(counts)}.</p>
      ) : (
        <>
          <div className="lt-big">
            <b>
              {counts.n} of {counts.floor}
            </b>
            <span>
              answers needed for a report · the floor is 30 or 60% of the school’s {counts.headcount}, whichever is
              higher
            </span>
          </div>
          <div className="lt-progress" aria-hidden="true">
            <i style={{ width: `${counts.floor ? Math.min(100, Math.round((counts.n / counts.floor) * 100)) : 0}%` }} />
          </div>
        </>
      )}
      <ol className="lt-steps">
        <li className={notSent === 0 ? "lt-step-done" : undefined}>
          <b>Send the links</b>
          <span>
            {sent === null
              ? "Who has been sent a link isn’t available right now."
              : `${sent} of ${withEmail} on the roster ${sent === 1 ? "has" : "have"} been sent a link.`}
          </span>
        </li>
        <li
          className={
            !("unavailable" in counts) && counts.n >= counts.floor ? "lt-step-done" : undefined
          }
        >
          <b>Answers come in</b>
          <span>
            {"unavailable" in counts
              ? "The count isn’t available."
              : counts.n >= counts.floor
                ? "Enough for a report."
                : `${counts.floor - counts.n} more needed${closesInDays !== null ? `, ${closesInDays} ${closesInDays === 1 ? "day" : "days"} left` : ""}.`}
          </span>
        </li>
        <li>
          <b>Close it to release the report</b>
          <span>
            {demo
              ? "Surveys can’t be closed in the demo; a school lead closes them on Culture Scan."
              : closes
                ? `It closes on its own ${closes}, or close it sooner on Culture Scan.`
                : "It has no close date: close it on Culture Scan."}
          </span>
        </li>
      </ol>
      {last ? (
        <p className="lt-focus-sub">
          Last time {last.n} of {last.headcount} answered{last.wave !== null ? ` (wave ${last.wave})` : ""}.
        </p>
      ) : null}
      <Actions>
        <Link href="/admin/survey" className="lt-button">
          {notSent !== null && notSent > 0
            ? `Email links to ${notSent} ${notSent === 1 ? "teacher" : "teachers"}`
            : "Open Culture Scan"}
        </Link>
      </Actions>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ tile 5

const GLOSS: Record<Dimension, string> = {
  efficacy: "Whether this faculty believes that together it can move the hardest-to-move students.",
  structural: "Whether the connections exist: who you can go to, how often, and the time for it.",
  relational: "Whether those connections are safe enough to say “that didn’t work”.",
  cognitive: "Whether the adults here mean the same things by good teaching.",
};

function ScaleRow({ d, earlier, later, label }: { d: Dimension; earlier: number | null; later: number; label: string | null }) {
  const W = 300;
  const H = 26;
  const sx = (v: number) => 8 + ((v - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * (W - 16);
  return (
    <li className="lt-dim">
      <div className="lt-dim-top">
        <b>{DIMENSION_LABEL[d]}</b>
        <span className="mono">
          {earlier !== null ? `${earlier.toFixed(2)} → ` : ""}
          {later.toFixed(2)}
          {label ? <em className={`lt-change lt-change-${label === "within noise" ? "flat" : label}`}> · {label}</em> : null}
        </span>
      </div>
      <p className="lt-dim-gloss">{GLOSS[d]}</p>
      <svg className="lt-scale" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <line x1={8} x2={W - 8} y1={H / 2} y2={H / 2} className="lt-scale-rule" />
        {[1, 2, 3, 4, 5, 6].map((t) => (
          <line key={t} x1={sx(t)} x2={sx(t)} y1={H / 2 - 4} y2={H / 2 + 4} className="lt-scale-rule" />
        ))}
        {earlier !== null ? (
          <>
            <line x1={sx(earlier)} x2={sx(later)} y1={H / 2} y2={H / 2} className="lt-scale-move" />
            <circle cx={sx(earlier)} cy={H / 2} r={5} className="lt-scale-earlier" />
          </>
        ) : null}
        <circle cx={sx(later)} cy={H / 2} r={5} className="lt-scale-later" />
      </svg>
    </li>
  );
}

export function Tile5View({
  view,
  includesSynthetic,
  unavailable,
}: {
  view: CultureView | null;
  includesSynthetic: boolean;
  unavailable?: string;
}) {
  if (!view) {
    return (
      <>
        <ViewHead id={5} />
        <p className="lt-empty">The Culture Scan {unavailable ?? "isn’t available right now"}.</p>
      </>
    );
  }
  if (view.kind === "none") {
    return (
      <>
        <ViewHead id={5} />
        <p className="lt-empty">
          No result yet. A result needs a closed scan
          {view.floor !== null ? ` with at least ${view.floor} answers` : " with enough answers"}.
        </p>
      </>
    );
  }
  const latest = view.latest;
  const wave = latest.survey.wave;
  const sub =
    view.kind === "compare"
      ? `Wave ${view.comparison.earlier.survey.wave} (${view.comparison.earlier.n} answered) against wave ${wave} (${view.comparison.later.n}), on the 1–6 scale. A change counts when it is more than twice its standard error.`
      : `${wave === null ? "This scan" : `Wave ${wave}`} (${latest.stats.n} answered), on the 1–6 scale. ${
          view.earlierNotReleased !== null
            ? `Wave ${view.earlierNotReleased} had too few answers to compare.`
            : "Nothing to compare it with yet."
        }`;
  return (
    <>
      <ViewHead id={5} sub={sub} />
      {includesSynthetic ? (
        <p className="lt-synthetic">These numbers include synthetic answers (demo data).</p>
      ) : null}
      <ul className="lt-dims">
        {view.kind === "compare"
          ? view.comparison.changes.map((c) => (
              <ScaleRow key={c.dimension} d={c.dimension} earlier={c.earlier} later={c.later} label={c.label} />
            ))
          : EFFICACY_FIRST.map((d) => (
              <ScaleRow key={d} d={d} earlier={null} later={latest.stats.dimensions[d].mean} label={null} />
            ))}
      </ul>
      {view.kind === "compare" ? (
        <p className="lt-legend">
          <span className="lt-key lt-key-earlier" /> wave {view.comparison.earlier.survey.wave}
          <span className="lt-key lt-key-later" /> wave {wave}
        </p>
      ) : null}
      <Actions>
        <Link href="/report" className="lt-button">
          Open the report
        </Link>
        <Link href="/admin?tile=1">Plan who works with whom</Link>
      </Actions>
    </>
  );
}

