import Link from "next/link";
import CreditRecordsTable from "@/components/CreditRecordsTable";
import { daysBetween, type PhaseCycle } from "@/lib/cycle-phase";
import { formatHours } from "@/lib/activity-time";
import { creditDay, firstName, recordsLabel, type LeadCreditView } from "@/lib/pd-credit";
import { DIMENSION_LABEL, type Dimension } from "@/lib/report/stats";
import {
  unavailableText,
  type CultureView,
  type Mixing,
  type MixTeacher,
  type Pace,
  type ScanWindowView,
  type StrengthsView,
  type Unavailable,
} from "@/lib/lead-tiles";
import {
  SCAN_ROWS,
  answeredHeading,
  belowFloorLine,
  changeText,
  cycleWeek,
  departmentGrid,
  labelLine,
  leadDate,
  monthRows,
  neverGroups,
  notPairedLine,
  openWaveLines,
  paceText,
  plural,
  priorityCaption,
  shade,
  shareBars,
  shareCaption,
  shareCount,
  shareText,
  weekCells,
  type PlanNext,
  type PriorityShare,
  type Share,
  type SuggestionTag,
} from "@/lib/lead-tabs";
import { evenPace } from "@/lib/lead-tiles";
import { LeadNotes, TabLink } from "./LeadershipTabs";
import CreditDecision from "./CreditDecision";
import SuggestionReview from "./SuggestionReview";

/**
 * The leadership page's four panels (task 50, D12-D15): server components, handed to LeadershipTabs as props. The
 * models and every sentence's rules are in src/lib/lead-tabs.ts (tested); this file only lays them out. Only the
 * tab links, the decision buttons and the return form are client code.
 */

export type PanelCycle = PhaseCycle & { strategic_priority: string | null };

const fullName = (t: { first_name: string | null; last_name: string | null } | null | undefined) =>
  [t?.first_name, t?.last_name].filter(Boolean).join(" ").trim() || "Someone";

function dates(c: { starts_at: string | null; ends_at: string | null }, today: string): string {
  const s = leadDate(c.starts_at, today);
  const e = leadDate(c.ends_at, today);
  return s && e ? `${s} – ${e}` : s || e || "no dates";
}

function Head({ title, sub }: { title: string; sub?: string | null }) {
  return (
    <header className="ld-head">
      <h2>{title}</h2>
      {sub ? <p className="ld-sub">{sub}</p> : null}
    </header>
  );
}

function Track({ value, of, marker }: { value: number; of: number; marker?: number | null }) {
  const w = of > 0 ? Math.min(100, Math.round((value / of) * 100)) : 0;
  return (
    <span className="ld-track" aria-hidden="true">
      <i style={{ width: `${w}%` }} />
      {marker !== undefined && marker !== null ? <b style={{ left: `${marker}%` }} /> : null}
    </span>
  );
}

// ================================================================================================ Plan

export function PlanPanel({
  today,
  next,
  plan,
  mix,
  tookPartLatest,
}: {
  today: string;
  next: PanelCycle | null;
  plan: PlanNext | null;
  /** null: the pairings or the teachers couldn't be read. */
  mix: Mixing | null;
  tookPartLatest: { pct: number; name: string } | null;
}) {
  return (
    <>
      <Head
        title={next ? `Before ${next.name}` : "Before the next cycle"}
        sub="Set up the next cycle, then decide who should work with whom. Pairing suggestions go to Approvals."
      />

      <div className="ld-box">
        <p className="mono ld-eyebrow">Next cycle</p>
        {next && plan ? (
          <>
            <div className="ld-box-top">
              <h3>{next.name}</h3>
              <Link href="/admin/cycles" className="ld-plain">
                Cycles
              </Link>
            </div>
            <p className="ld-sm">
              {dates(next, today)}
              {next.strategic_priority ? ` · Priority: ${next.strategic_priority}` : " · No priority set"}
            </p>
            <div className="ld-meter">
              <span>
                Teachers paired{" "}
                <b>
                  {plan.paired} of {plan.teachers}
                </b>
              </span>
              <Track value={plan.paired} of={plan.teachers} />
            </div>
            {plan.suggested > 0 ? (
              <p className="ld-sm">
                {plan.suggested} more {plan.suggested === 1 ? "teacher" : "teachers"} suggested a partner ·{" "}
                <TabLink tab="approvals" className="ld-link">
                  Review in Approvals
                </TabLink>
              </p>
            ) : null}
          </>
        ) : (
          <>
            <h3>The next cycle isn’t set up yet</h3>
            <p className="ld-sm">
              Set its dates and a priority. Then teachers can suggest a partner, and each suggestion comes to Approvals.
            </p>
            <Link href="/admin/cycles" className="btn">
              Set up the next cycle
            </Link>
          </>
        )}
      </div>

      <NotPaired next={next} plan={plan} mix={mix} tookPartLatest={tookPartLatest} />

      <section className="ld-sec">
        <h3 className="ld-h3">Who should work with whom next?</h3>
        <p className="ld-cap">
          How many pairs each two departments have had, over every cycle so far. A dashed square: those two departments
          have never been paired.
        </p>
        {!mix ? (
          <p className="ld-sm">The pairings {unavailableText({ unavailable: "error" })}.</p>
        ) : !mix.ready ? (
          <p className="ld-sm">
            {mix.departments.length < 2
              ? "Mixing shows once at least two departments have teachers."
              : `Mixing shows once departments are set: ${mix.unassigned} of ${mix.teachers} teachers have none.`}{" "}
            <Link href="/admin/people">Set departments on People</Link>
          </p>
        ) : (
          <DepartmentGrid mix={mix} />
        )}
      </section>

      {mix && mix.perCycle.length ? (
        <section className="ld-sec">
          <h3 className="ld-h3">From different departments, pairs by cycle</h3>
          <ul className="ld-rows">
            {mix.perCycle.slice(-3).map((c) => (
              <li key={c.cycleId} className="ld-cross">
                <span>{c.name}</span>
                <span>
                  {c.across} of {c.total}
                </span>
                <Track value={c.across} of={c.total} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="ld-more">
        <Link href="/admin/pairings">See every pair on the Pairings screen</Link>
      </p>
    </>
  );
}

function NameColumns({ people }: { people: readonly MixTeacher[] }) {
  return (
    <ul className="ld-names">
      {people.map((t) => (
        <li key={t.id}>
          {fullName(t)}
          {t.department ? <span className="ld-grey"> · {t.department}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function NotPaired({
  next,
  plan,
  mix,
  tookPartLatest,
}: {
  next: PanelCycle | null;
  plan: PlanNext | null;
  mix: Mixing | null;
  tookPartLatest: { pct: number; name: string } | null;
}) {
  if (!mix) return null;
  if (next && plan) {
    const n = plan.notPaired.length;
    const line = notPairedLine(plan.neverPaired, plan.neverSuggested, plan.byDepartment !== null);
    return (
      <section className="ld-sec">
        <h3 className="ld-h3">
          Not paired for {next.name} yet <span className="ld-amber">{n}</span>
        </h3>
        {n === 0 ? (
          <p className="ld-cap">Every teacher is paired.</p>
        ) : (
          <>
            {line ? <p className="ld-cap">{line}</p> : null}
            {plan.byDepartment ? (
              <>
                <ul className="ld-names">
                  {plan.byDepartment.map((d) => (
                    <li key={d.department}>
                      {d.department}{" "}
                      <span className="ld-grey">
                        {d.n} of {d.of}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="ld-more">
                  <Link href="/admin/pairings">See their names</Link>
                </p>
              </>
            ) : (
              <NameColumns people={plan.notPaired} />
            )}
          </>
        )}
      </section>
    );
  }
  const n = mix.unpaired.length;
  return (
    <section className="ld-sec">
      <h3 className="ld-h3">
        Not in any pairing yet <span className="ld-amber">{n}</span>
      </h3>
      {n === 0 ? (
        <p className="ld-cap">Every teacher is paired.</p>
      ) : (
        <>
          <p className="ld-cap">
            {n === 1 ? "They have never been paired." : "None of them has ever been paired."}
            {tookPartLatest
              ? ` Pairing them is the most direct way to raise the share who took part (${tookPartLatest.pct}% in ${tookPartLatest.name}).`
              : ""}
          </p>
          <NameColumns people={mix.unpaired} />
        </>
      )}
    </section>
  );
}

function DepartmentGrid({ mix }: { mix: Mixing }) {
  const grid = departmentGrid(mix);
  const groups = neverGroups(mix.never);
  const cols = { gridTemplateColumns: `minmax(112px, 150px) repeat(${grid.departments.length}, minmax(40px, 1fr))` };
  return (
    <div className="ld-grid-wrap">
      <div>
        <div className="ld-grid" style={cols} role="table" aria-label="Pairs between departments, every cycle">
          <span role="columnheader" />
          {grid.departments.map((d) => (
            <span key={d.name} role="columnheader" className="mono ld-axis" title={d.name}>
              {d.short}
            </span>
          ))}
          {grid.rows.map((row, i) => (
            <div key={grid.departments[i].name} role="row" className="ld-grid-row">
              <span role="rowheader" className="ld-grid-name">
                {grid.departments[i].name} <span className="ld-grey">{grid.departments[i].teachers}</span>
              </span>
              {row.map((c) => {
                const title = c.inside
                  ? `Inside ${c.row}: ${plural(c.pairs, "pair", "pairs")}`
                  : c.never
                    ? `${c.col} and ${c.row}: never paired`
                    : `${c.col} and ${c.row}: ${plural(c.pairs, "pair", "pairs")}`;
                const cls = c.inside ? "ld-cell ld-inside" : c.never ? "ld-cell ld-never" : `ld-cell ld-s${shade(c.pairs)}`;
                return (
                  <span key={c.col} role="cell" className={cls} title={title} aria-label={title}>
                    {c.never ? "" : c.pairs}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        <p className="ld-legend">
          <span className="ld-key ld-s1" /> 1 <span className="ld-key ld-s2" /> 2 <span className="ld-key ld-s3" /> 3{" "}
          <span className="ld-key ld-s4" /> 4 <span className="ld-key ld-s6" /> 6 or more pairs
          <span className="ld-key ld-never" /> never paired <span className="ld-key ld-inside" /> inside a department
        </p>
      </div>
      <aside className="ld-never-list">
        <h4 className="ld-h4">
          Never paired <span className="ld-amber">{mix.never.length}</span>
        </h4>
        {groups.length ? (
          <>
            <p className="ld-cap">Each listed once, under the department missing the most.</p>
            <dl>
              {groups.map((g) => (
                <div key={g.department}>
                  <dt>{g.department}</dt>
                  <dd>{g.partners.join(", ")}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <p className="ld-cap">Every pair of departments has worked together.</p>
        )}
      </aside>
    </div>
  );
}

// ================================================================================================ This cycle

export type CycleShares = { tookPart: Share; logged: Share; cross: Share; priority: PriorityShare };

export type CyclePanelProps =
  | { kind: "none" }
  | {
      kind: "running";
      today: string;
      cycle: PanelCycle;
      pace: Pace | Unavailable | null;
      soFar: CycleShares;
    }
  | {
      kind: "ended";
      today: string;
      /** This cycle and up to two ended before it, oldest first (this one last). */
      cycles: PanelCycle[];
      shares: CycleShares[];
      district: string | null;
      pace: Pace | Unavailable | null;
      strengths: StrengthsView;
    };

export function CyclePanel(props: CyclePanelProps) {
  if (props.kind === "none") {
    return (
      <>
        <Head title="No cycle yet" sub="The pace and what each cycle added up to show here once a cycle starts." />
        <p className="ld-sm">
          <TabLink tab="plan" className="ld-link">
            Set one up in Plan
          </TabLink>
        </p>
      </>
    );
  }
  if (props.kind === "running") {
    const { cycle, today, soFar } = props;
    const w = cycleWeek(cycle, today);
    return (
      <>
        <Head title={`How ${cycle.name} is going`} sub={`${dates(cycle, today)}${w ? ` · week ${w.week} of ${w.of}` : ""}`} />
        <PaceSection pace={props.pace} cycle={cycle} today={today} ended={false} first />
        <section className="ld-sec">
          <h3 className="ld-h3">So far</h3>
          <div className="ld-stats">
            <Stat title="Teachers who took part" s={soFar.tookPart} caption={shareCount(soFar.tookPart, ["teacher", "teachers"])} />
            <Stat title="Pairs that logged their visit" s={soFar.logged} caption={shareCount(soFar.logged, ["pair", "pairs"])} />
            <Stat title="Pairs from different departments" s={soFar.cross} caption={shareCount(soFar.cross, ["pair", "pairs"])} />
            <Stat
              title="Visits on the cycle’s priority"
              s={soFar.priority.share}
              caption={priorityCaption(soFar.priority, undefined)}
              sub={soFar.priority.priority}
            />
          </div>
          <p className="ld-cap">
            Compared with the cycles before once {cycle.name} ends: a half-finished cycle against whole ones would always
            look behind.
          </p>
        </section>
      </>
    );
  }

  const { cycles, shares, today } = props;
  const cycle = cycles[cycles.length - 1];
  const ago = cycle.ends_at ? daysBetween(cycle.ends_at, today) : null;
  const agoText = ago === null ? "" : ago <= 0 ? " · ended today" : ago === 1 ? " · ended yesterday" : ` · ended ${ago} days ago`;
  const before = cycles.length === 3 ? " What it added up to, with the two cycles before it." : cycles.length === 2 ? " What it added up to, with the cycle before it." : "";
  const last = shares.length - 1;
  const prev = last > 0 ? shares[last - 1] : undefined;
  const labels = labelLine(cycles);
  return (
    <>
      <Head title={`${cycle.name} is over`} sub={`${dates(cycle, today)}${agoText}.${before}`} />
      <div className="ld-stats">
        <ShareCard
          title="Teachers who took part"
          s={shares[last].tookPart}
          caption={shareCaption(shares[last].tookPart, prev?.tookPart, ["teacher", "teachers"])}
          cycles={cycles}
          values={shares.map((x) => x.tookPart)}
        />
        <ShareCard
          title="Pairs that logged their visit"
          s={shares[last].logged}
          caption={shareCaption(shares[last].logged, prev?.logged, ["pair", "pairs"])}
          cycles={cycles}
          values={shares.map((x) => x.logged)}
        />
        <ShareCard
          title="Pairs from different departments"
          s={shares[last].cross}
          caption={shareCaption(shares[last].cross, prev?.cross, ["pair", "pairs"])}
          cycles={cycles}
          values={shares.map((x) => x.cross)}
        />
        <div className="ld-stat">
          <p className="ld-sm">Visits on the cycle’s priority</p>
          <p className="ld-figure">{shareText(shares[last].priority.share)}</p>
          <p className="ld-cap">{priorityCaption(shares[last].priority, prev?.priority)}</p>
          <ul className="ld-prio">
            {cycles.map((c, i) => (
              <li key={c.id}>
                <span>{shares[i].priority.priority ?? "No priority set"}</span>
                <span>{shares[i].priority.priority ? shareText(shares[i].priority.share) : ""}</span>
              </li>
            ))}
          </ul>
          {cycles.length > 1 ? <p className="ld-cap">Each cycle had its own priority, so these aren’t one trend.</p> : null}
        </div>
      </div>
      {labels && cycles.length > 1 ? <p className="ld-cap">{labels}</p> : null}

      {props.district ? (
        <p className="ld-box ld-district">
          <b>For your district report:</b> {props.district}
        </p>
      ) : null}

      <PaceSection pace={props.pace} cycle={cycle} today={today} ended />

      <section className="ld-sec">
        <h3 className="ld-h3">What teachers noticed in each other · {cycle.name}</h3>
        {props.strengths.kind === "none" ? (
          <p className="ld-cap">Strengths are {props.strengths.text}.</p>
        ) : props.strengths.kind === "few" ? (
          <p className="ld-cap">Fewer than 5 records were submitted, so no strengths are shown.</p>
        ) : (
          <>
            <ul className="ld-names ld-tags-list">
              {props.strengths.shown.map((s) => (
                <li key={s.tag}>
                  <span>{s.tag}</span> <span className="ld-grey">{s.count}</span>
                </li>
              ))}
            </ul>
            {props.strengths.otherLine ? <p className="ld-cap">{props.strengths.otherLine}</p> : null}
          </>
        )}
      </section>
    </>
  );
}

function Stat({ title, s, caption, sub }: { title: string; s: Share; caption: string; sub?: string | null }) {
  return (
    <div className="ld-stat">
      <p className="ld-sm">{title}</p>
      <p className={s.kind === "value" ? "ld-figure" : "ld-figure ld-figure-text"}>{shareText(s)}</p>
      {s.kind === "value" ? <p className="ld-cap">{caption}</p> : null}
      {sub ? <p className="ld-cap">{sub}</p> : null}
    </div>
  );
}

function ShareCard({
  title,
  s,
  caption,
  cycles,
  values,
}: {
  title: string;
  s: Share;
  caption: string;
  cycles: PanelCycle[];
  values: Share[];
}) {
  const bars = shareBars(cycles, values);
  return (
    <div className="ld-stat">
      <p className="ld-sm">{title}</p>
      <p className={s.kind === "value" ? "ld-figure" : "ld-figure ld-figure-text"}>{shareText(s)}</p>
      {s.kind === "value" ? <p className="ld-cap">{caption}</p> : null}
      {bars.length > 1 ? (
        <>
          <div className="ld-cols" style={{ gridTemplateColumns: `repeat(${bars.length}, 1fr)` }}>
            {bars.map((b) => (
              <div key={b.name} className="ld-col" title={`${b.name}: ${b.text}`}>
                <span className="ld-col-value">{b.pct !== null ? b.text : ""}</span>
                {b.pct !== null ? (
                  <i className={b.current ? "ld-col-now" : undefined} style={{ height: `${Math.max(1, Math.round(b.pct * 0.56))}px` }} />
                ) : (
                  <span className="ld-col-hidden">{b.text}</span>
                )}
              </div>
            ))}
          </div>
          <div className="mono ld-lbls" style={{ gridTemplateColumns: `repeat(${bars.length}, 1fr)` }}>
            {bars.map((b) => (
              <span key={b.name}>{b.label}</span>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

function PaceSection({
  pace,
  cycle,
  today,
  ended,
  first = false,
}: {
  pace: Pace | Unavailable | null;
  cycle: PanelCycle;
  today: string;
  ended: boolean;
  first?: boolean;
}) {
  const cls = first ? "ld-sec ld-sec-first" : "ld-sec";
  if (!pace || "unavailable" in pace) {
    return (
      <section className={cls}>
        <h3 className="ld-h3">Pace</h3>
        <p className="ld-cap">The pace is {pace ? unavailableText(pace) : unavailableText({ unavailable: "error" })}.</p>
      </section>
    );
  }
  if (!cycle.starts_at || !cycle.ends_at) {
    return (
      <section className={cls}>
        <h3 className="ld-h3">Pace</h3>
        <p className="ld-cap">
          {pace.visits} of {pace.pairs} pairs have logged their visit. The pace shows once the cycle has both dates.
        </p>
      </section>
    );
  }
  const rows = monthRows({ pace, starts: cycle.starts_at, ends: cycle.ends_at, today, ended });
  const { cells, months } = weekCells(pace, cycle.starts_at, cycle.ends_at, today);
  const text = paceText({ pace, cycle, today, ended, even: ended ? null : evenPace(pace.pairs, cycle.starts_at, cycle.ends_at, today) });
  const future = cells.some((c) => c.future);
  const weekCols = { gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` };
  return (
    <section className={cls}>
      <h3 className="ld-h3">Pace</h3>
      <div className="ld-pace">
        <div>
          <div className="ld-mrow ld-mrow-head">
            <span>By the end of</span>
            <span>Pairs that logged their visit, out of {pace.pairs}</span>
            <span>Visits · even pace</span>
          </div>
          {rows.map((r) => (
            <div key={r.label} className={`ld-mrow ld-mrow-${r.kind}`}>
              <span>{r.label}</span>
              {r.fill !== null ? (
                <span className="ld-bar" aria-hidden="true">
                  <i style={{ width: `${r.fill}%` }} />
                  {r.marker !== null && r.kind !== "end" ? <b style={{ left: `${r.marker}%` }} /> : null}
                </span>
              ) : (
                <span className="ld-bar ld-bar-empty" aria-hidden="true" />
              )}
              <span>
                <b>{r.count}</b> · {r.even}
                {r.tail ? <span className="ld-grey">{r.tail}</span> : null}
              </span>
            </div>
          ))}
          <p className="ld-legend">
            <span className="ld-key ld-key-fill" /> visits logged <span className="ld-key ld-key-mark" /> an even pace
          </p>

          <h4 className="ld-h4">Week by week</h4>
          <p className="ld-cap">A filled week is one where the count reached the next multiple of 5.</p>
          <div className="ld-weeks" style={weekCols}>
            {cells.map((c) => (
              <span
                key={c.week}
                className={c.filled ? "ld-week ld-week-on" : c.future ? "ld-week ld-week-future" : "ld-week"}
                title={`Week of ${leadDate(c.week, today)}${c.filled ? ": reached the next 5" : c.future ? ": still to come" : ""}`}
              />
            ))}
          </div>
          <div className="mono ld-week-months" style={weekCols}>
            {months.map((m, i) => (
              <span key={`${m.label}-${i}`} style={{ gridColumn: `span ${m.span}` }}>
                {m.label}
              </span>
            ))}
          </div>
          {future ? <p className="ld-cap">The lighter weeks are still to come.</p> : null}
        </div>

        <aside className="ld-pace-side">
          <p className="ld-big">
            {text.headline} <span className="ld-unit">{text.unit}</span>
          </p>
          <p>{text.line}</p>
          {text.left ? (
            <>
              <h4 className="ld-h4">What’s left</h4>
              <p>{text.left}</p>
            </>
          ) : null}
          <p className="ld-cap ld-pace-note">{text.note}</p>
        </aside>
      </div>
    </section>
  );
}

// ================================================================================================ Culture Scan

export function ScanPanel({
  today,
  demo,
  unavailable,
  scan,
  culture,
  headline,
  includesSynthetic,
}: {
  today: string;
  demo: boolean;
  /** Set when the Culture Scan couldn't be read at all. */
  unavailable: string | null;
  scan: ScanWindowView | null;
  culture: CultureView | null;
  /** tile5's headline for the latest result. */
  headline: string | null;
  includesSynthetic: boolean;
}) {
  if (unavailable) {
    return (
      <>
        <Head title="Culture Scan" />
        <p className="ld-sm">The Culture Scan {unavailable}.</p>
      </>
    );
  }
  return (
    <>
      <Head title="Culture Scan" sub="The scan that’s open now, then what the last one found." />
      <OpenWave scan={scan} demo={demo} />
      <section className="ld-sec">
        <p className="mono ld-eyebrow">Latest results</p>
        <LatestResult culture={culture} headline={headline} today={today} includesSynthetic={includesSynthetic} />
        <p className="ld-more">
          <Link href="/report">Open the full report</Link>
        </p>
      </section>
    </>
  );
}

function OpenWave({ scan, demo }: { scan: ScanWindowView | null; demo: boolean }) {
  if (!scan || scan.kind !== "open") {
    const lc = scan && scan.kind === "closed" ? scan.lastClosed : null;
    const below = lc && !("unavailable" in lc.counts) && lc.counts.status === "below-floor" ? lc : null;
    return (
      <div className="ld-box">
        <p className="ld-sm">
          No wave open.
          {below && !("unavailable" in below.counts) ? ` ${belowFloorLine(below.survey.wave, below.counts.n, below.counts.floor)}` : ""}
        </p>
        <Link href="/admin/survey" className="ld-link">
          Start the next one on the Culture Scan screen
        </Link>
      </div>
    );
  }
  const wave = scan.survey.wave === null ? "Culture Scan" : `Wave ${scan.survey.wave}`;
  const counts = "unavailable" in scan.counts ? null : scan.counts;
  const lines = openWaveLines({
    n: counts?.n ?? null,
    floor: counts?.floor ?? null,
    notSent: scan.notSent,
    closesInDays: scan.closesInDays,
    demo,
  });
  return (
    <div className="ld-box">
      <p className="mono ld-eyebrow">{wave} · open now</p>
      {counts ? (
        <>
          <h3>{answeredHeading(counts.n, counts.floor)}</h3>
          <Track value={counts.n} of={counts.floor} />
        </>
      ) : (
        <h3>The answer count is {unavailableText(scan.counts as Unavailable)}</h3>
      )}
      {lines.map((l) => (
        <p key={l} className="ld-sm">
          {l}
        </p>
      ))}
      {scan.notSent ? (
        <Link href="/admin/survey" className="btn">
          Send {plural(scan.notSent, "link", "links")}
        </Link>
      ) : null}
    </div>
  );
}

const mean2 = (x: number) => x.toFixed(2);

function LatestResult({
  culture,
  headline,
  today,
  includesSynthetic,
}: {
  culture: CultureView | null;
  headline: string | null;
  today: string;
  includesSynthetic: boolean;
}) {
  if (!culture || culture.kind === "none") return <p className="ld-sm">No result yet.</p>;
  const latest = culture.latest;
  const wave = latest.survey.wave;
  const closed = leadDate(latest.closesAt, today);
  const caption = `${wave === null ? "This scan" : `Wave ${wave}`}${closed ? ` · closed ${closed}` : ""} · ${plural(latest.stats.n, "person", "people")} answered`;
  const synthetic = includesSynthetic ? <p className="ld-cap">These numbers include synthetic answers (demo data).</p> : null;
  if (culture.kind === "one") {
    return (
      <>
        <h3 className="ld-h3">{wave === null ? "This scan" : `Wave ${wave}`}</h3>
        <p className="ld-cap">{caption}</p>
        {synthetic}
        <table className="ld-table ld-scan">
          <thead>
            <tr>
              <th scope="col">Dimension</th>
              <th scope="col">{wave === null ? "Mean" : `Wave ${wave}`}</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {SCAN_ROWS.map((r) => (
              <tr key={r.dimension}>
                <th scope="row">
                  {r.label} <span className="ld-grey">{r.gloss}</span>
                </th>
                <td>{mean2(latest.stats.dimensions[r.dimension].mean)}</td>
                <td className="ld-grey">
                  {culture.earlierNotReleased !== null ? `wave ${culture.earlierNotReleased} had too few answers` : "nothing to compare yet"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  }
  const c = culture.comparison;
  const byDim = new Map(c.changes.map((x) => [x.dimension as Dimension, x]));
  const a = c.earlier.survey.wave;
  return (
    <>
      <h3 className="ld-h3">
        {headline ?? DIMENSION_LABEL.structural}
        {a !== null ? ` since wave ${a}` : ""}
      </h3>
      <p className="ld-cap">{caption}</p>
      {synthetic}
      <table className="ld-table ld-scan">
        <thead>
          <tr>
            <th scope="col">Dimension</th>
            <th scope="col">{a === null ? "Before" : `Wave ${a}`}</th>
            <th scope="col">{wave === null ? "Now" : `Wave ${wave}`}</th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {SCAN_ROWS.map((r) => {
            const x = byDim.get(r.dimension);
            if (!x) return null;
            return (
              <tr key={r.dimension}>
                <th scope="row">
                  {r.label} <span className="ld-grey">{r.gloss}</span>
                </th>
                <td>{mean2(x.earlier)}</td>
                <td>{mean2(x.later)}</td>
                <td className={x.label === "within noise" ? "ld-grey" : "ld-change"}>{changeText(x.label, x.difference)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

// ================================================================================================ Approvals

export type SuggestionRow = {
  id: string;
  requester: { name: string; department: string | null };
  verb: "visiting" | "hosting";
  other: { name: string; department: string | null };
  day: string | null;
  cycleName: string | null;
  tags: SuggestionTag[];
};

export function ApprovalsPanel({
  today,
  schoolId,
  suggestions,
  canTakeSuggestions,
  credit,
}: {
  today: string;
  schoolId: string;
  suggestions: SuggestionRow[];
  canTakeSuggestions: boolean;
  /** null: PD hours aren't on this site yet (051), so the section is left out. */
  credit: LeadCreditView | null;
}) {
  const waitingTeachers = credit ? new Set(credit.waiting.map((q) => q.teacher_id)).size : 0;
  const person = (p: { name: string; department: string | null }) => (
    <>
      <b>{p.name}</b>
      {p.department ? ` · ${p.department}` : ""}
    </>
  );
  return (
    <>
      <Head
        title="Approvals"
        sub="Everything waiting on you. Pairing suggestions come in before a cycle; PD hours after one ends."
      />

      <section className="ld-sec ld-sec-first">
        <h3 className="ld-h3">
          Pairing suggestions{" "}
          <span className="ld-status">· {suggestions.length ? `${suggestions.length} waiting` : "none waiting"}</span>
        </h3>
        <LeadNotes prefix="pair:" />
        {suggestions.length ? (
          <ul className="ld-reqs">
            {suggestions.map((s) => (
              <li key={s.id} className="ld-req">
                <p>
                  {person(s.requester)} suggests {s.verb} {person(s.other)}
                </p>
                <p className="ld-cap">
                  Suggested {leadDate(s.day, today)}
                  {s.cycleName ? ` · ${s.cycleName}` : ""}
                </p>
                {s.tags.length ? (
                  <ul className="ld-chips">
                    {s.tags.map((t) => (
                      <li key={t.text} className={t.tone === "teal" ? "ld-chip ld-chip-teal" : "ld-chip"}>
                        {t.text}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <SuggestionReview pairingId={s.id} names={`${s.requester.name} and ${s.other.name}`} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="ld-empty">
            None waiting.
            {canTakeSuggestions ? null : (
              <>
                {" "}
                Teachers can suggest a partner once the next cycle is set up.{" "}
                <TabLink tab="plan" className="ld-plain">
                  Set it up in Plan
                </TabLink>
              </>
            )}
          </p>
        )}
      </section>

      {credit ? (
        <section className="ld-sec">
          <div className="ld-h3-row">
            <h3 className="ld-h3">
              PD hours{" "}
              <span className="ld-status">
                · {waitingTeachers ? `${plural(waitingTeachers, "teacher", "teachers")} waiting` : "none waiting"}
              </span>
            </h3>
            <p className="ld-cap">Only teachers who chose to send their hours appear here.</p>
          </div>
          <LeadNotes prefix="credit:" />
          {credit.waiting.length ? (
            <ul className="ld-reqs">
              {credit.waiting.map((q) => {
                const first = firstName(q.teacher_name);
                return (
                  <li key={q.id} className="ld-req">
                    <div className="ld-req-top">
                      <div>
                        <p>
                          <b>{q.teacher_name}</b>
                          {q.department ? ` · ${q.department}` : ""}
                        </p>
                        <p className="ld-cap">
                          {q.cycle_name} · {recordsLabel(q.records.length)} · sent {leadDate(creditDay(q.sent_at, schoolId), today)}
                        </p>
                      </div>
                      <div className="ld-req-min">
                        <p className="ld-mins">
                          {q.minutes} <span className="ld-unit">min</span>
                        </p>
                        <p className="ld-cap">{formatHours(q.minutes)} hours</p>
                      </div>
                    </div>
                    <CreditRecordsTable records={q.records} you={false} />
                    <p className="ld-cap">What {first} sent: dates, times and minutes only. Never what was written.</p>
                    <CreditDecision requestId={q.id} first={first} minutes={q.minutes} />
                  </li>
                );
              })}
            </ul>
          ) : null}
          {credit.decided.length ? (
            <>
              <h4 className="ld-h4">Decided ({credit.decided.length})</h4>
              <ul className="ld-rows">
                {credit.decided.map((q) => (
                  <li key={q.id} className="ld-decided">
                    <span>
                      {q.teacher_name}
                      {q.department ? ` · ${q.department}` : ""} · {q.cycle_name} · {q.minutes} min
                    </span>
                    <span className="ld-grey">
                      {q.status === "approved" ? "Approved" : "Returned"} by {q.decided_by_name ?? "a lead"} on{" "}
                      {leadDate(creditDay(q.decided_at, schoolId), today)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
