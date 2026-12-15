import { formatClock } from "@/lib/activity-time";
import { showCycleDate } from "@/lib/cycles";
import type { CreditRecord } from "@/lib/pd-credit";

/**
 * The rows of a PD credit request (H7, task 48): role, partner, visit, debrief, minutes. What the teacher reviews
 * before sending, and what the lead sees in Approvals; never what was written, the domain or the tags.
 */

/** "Oct 16, 9:35 AM – 10:15 AM"; "—" with no date. */
export function partText(date: string | null | undefined, start: string | null | undefined, end: string | null | undefined) {
  const day = showCycleDate(date ?? null);
  if (!day) return "—";
  return `${day.replace(/, \d{4}$/, "")}, ${formatClock(start)} – ${formatClock(end)}`;
}

/** The rows a request freezes (or froze): role, partner, visit, debrief, minutes. Shared with the lead's tile. */
export default function CreditRecordsTable({ records, you = true }: { records: readonly CreditRecord[]; you?: boolean }) {
  return (
    <div className="pl-table-wrap">
      <table className="pl-table pd-table">
        <thead>
          <tr>
            <th scope="col">Role</th>
            <th scope="col">Partner</th>
            <th scope="col">Visit</th>
            <th scope="col">Debrief</th>
            <th scope="col" className="pl-num">
              Minutes
            </th>
          </tr>
        </thead>
        <tbody>
          {records.map((r) => (
            <tr key={r.log_id}>
              <td>{r.role === "visited" ? (you ? "You visited" : "Visited") : you ? "You hosted" : "Hosted"}</td>
              <td>{r.partner_name}</td>
              <td>{partText(r.visit_date, r.visit_start, r.visit_end)}</td>
              <td>{partText(r.debrief_date, r.debrief_start, r.debrief_end)}</td>
              <td className="pl-num">{r.minutes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

