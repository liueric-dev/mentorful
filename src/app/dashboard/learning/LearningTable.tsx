import { formatClock } from "@/lib/activity-time";
import { showCycleDate } from "@/lib/cycles";
import { hoursLabel, totalsByYear, type LearningRow } from "@/lib/learning-record";

function span(start: string | null, end: string | null): string {
  return `${formatClock(start)} – ${formatClock(end)}`;
}

/**
 * The record's table (H2): one row per submitted record, with its cycle, date, role, partner, the visit's and the
 * debrief's times and the minutes credited (task 42's rule). No record text. Shared by the page and its print
 * view, so both show the same thing.
 */
export function LearningTable({ rows }: { rows: LearningRow[] }) {
  if (rows.length === 0) {
    return <p className="tch-empty">No submitted records yet. A record appears here once it is submitted.</p>;
  }
  return (
    <div className="pl-table-wrap">
      <table className="pl-table">
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Cycle</th>
            <th scope="col">Role</th>
            <th scope="col">With</th>
            <th scope="col">Visit</th>
            <th scope="col">Debrief</th>
            <th scope="col" className="pl-num">
              Minutes
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.logId}>
              <td>{showCycleDate(r.date) ?? "—"}</td>
              <td>
                {r.cycleName}
                {r.schoolYear ? <span className="pl-year"> · {r.schoolYear}</span> : null}
              </td>
              <td>{r.role === "hosted" ? "Hosted" : "Visited"}</td>
              <td>{r.partner}</td>
              <td>{r.visit ? `${showCycleDate(r.visit.date)}, ${span(r.visit.start, r.visit.end)}` : "—"}</td>
              <td>{r.debrief ? `${showCycleDate(r.debrief.date)}, ${span(r.debrief.start, r.debrief.end)}` : "—"}</td>
              <td className="pl-num">{r.minutes ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Totals per school year (newest first), each with its cycles. */
export function LearningTotals({ rows }: { rows: LearningRow[] }) {
  const years = totalsByYear(rows);
  if (years.length === 0) return null;
  return (
    <ul className="pl-years">
      {years.map((y) => (
        <li key={y.schoolYear ?? "none"}>
          <div className="pl-year-head">
            <b>{y.schoolYear ?? "No school year"}</b>
            <span>
              {hoursLabel(y.minutes)} · {y.records} {y.records === 1 ? "record" : "records"}
            </span>
          </div>
          <ul className="pl-cycles">
            {y.cycles.map((c) => (
              <li key={c.cycleId ?? c.cycleName}>
                {c.cycleName}: {c.minutes} minutes ({c.records} {c.records === 1 ? "record" : "records"})
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
