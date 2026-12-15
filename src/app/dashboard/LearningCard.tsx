import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { pickCurrentCycle } from "@/lib/cycles";
import { formatHours, hoursFromMinutes } from "@/lib/activity-time";
import { minutesInYear, schoolYear } from "@/lib/learning-record";
import { CREDIT_PROMISE, creditByCycle, recordsLabel } from "@/lib/pd-credit";
import { myLearning } from "./learning/load";

/**
 * "Professional learning: h hours in 2025-26" (H2; task 43), linking to the record page; restyled for the
 * dashboard's sidebar in task 46 ("No hours yet in 2025-26" at zero). The year is the school year of the school's
 * current cycle (pickCurrentCycle, task 31), not today's: the demo's records are in earlier years than today's.
 * With no current cycle the card just links to the page. Reads on the session client.
 *
 * Task 48 (H7) adds the "PD credit" list: one entry per cycle with minutes, newest first (the newest open), with
 * its status chip and line, and "Review and send →" where a cycle can be sent. Without script 051 on the site
 * (the requests can't be read) the list is left out.
 */
export default async function LearningCard({ meId, schoolId }: { meId: string; schoolId: string | null }) {
  const supabase = await createClient();
  const { rows, cycles, requests } = await myLearning(supabase, meId, schoolId, false);
  const year = schoolYear(pickCurrentCycle(cycles));
  const minutes = year ? minutesInYear(rows, year) : 0;
  const hours = hoursFromMinutes(minutes);
  const shown = formatHours(minutes);
  const today = new Date().toISOString().slice(0, 10);
  const credits = requests
    ? creditByCycle({ rows, cycles, requests, today, schoolId }).filter((c) => c.minutes > 0)
    : [];

  return (
    <section className="tch-card side-card pl-card">
      <h2 className="mono side-label">Professional learning</h2>
      {year ? (
        hours > 0 ? (
          <p className="pl-figure">
            <b>{shown}</b> {hours === 1 ? "hour" : "hours"} in {year}
          </p>
        ) : (
          <p className="pl-figure pl-figure-none">No hours yet in {year}</p>
        )
      ) : null}
      {credits.length ? (
        <div className="pd-card">
          <h3>PD credit</h3>
          <ul className="pd-card-list">
            {credits.map((c, i) => (
              <li key={c.cycleId}>
                <details open={i === 0}>
                  <summary>
                    <span>
                      <b>{c.cycleName}</b>{" "}
                      <span className="pd-card-meta">
                        · {c.minutes} min · {recordsLabel(c.records)}
                      </span>
                    </span>
                    <span className={`pd-chip pd-chip-${c.tone}`}>{c.chip}</span>
                  </summary>
                  {c.line ? <p className="pd-card-line">{c.line}</p> : null}
                  {c.state.kind === "returned" && c.state.request.note ? (
                    <p className="pd-card-line">“{c.state.request.note}”</p>
                  ) : null}
                  {c.canSend ? (
                    <Link href={`/dashboard/learning?review=${c.cycleId}#cycle-${c.cycleId}`}>Review and send →</Link>
                  ) : null}
                </details>
              </li>
            ))}
          </ul>
          <p className="pd-card-promise">{CREDIT_PROMISE}</p>
        </div>
      ) : null}
      <Link href="/dashboard/learning">Your full record →</Link>
    </section>
  );
}
