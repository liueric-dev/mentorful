import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { pickCurrentCycle } from "@/lib/cycles";
import { formatHours, hoursFromMinutes } from "@/lib/activity-time";
import { minutesInYear, schoolYear } from "@/lib/learning-record";
import { myLearning } from "./learning/load";

/**
 * "Professional learning: h hours in 2025-26" (H2; task 43), linking to the record page; restyled for the
 * dashboard's sidebar in task 46 ("No hours yet in 2025-26" at zero). The year is the school year of the school's
 * current cycle (pickCurrentCycle, task 31), not today's: the demo's records are in earlier years than today's.
 * With no current cycle the card just links to the page. Reads on the session client.
 */
export default async function LearningCard({ meId, schoolId }: { meId: string; schoolId: string | null }) {
  const supabase = await createClient();
  const { rows, cycles } = await myLearning(supabase, meId, schoolId, false);
  const year = schoolYear(pickCurrentCycle(cycles));
  const minutes = year ? minutesInYear(rows, year) : 0;
  const hours = hoursFromMinutes(minutes);
  const shown = formatHours(minutes);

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
      <Link href="/dashboard/learning">Your record, by cycle and school year →</Link>
    </section>
  );
}
