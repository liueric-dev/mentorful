import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { pickCurrentCycle } from "@/lib/cycles";
import { hoursLabel, minutesInYear, schoolYear } from "@/lib/learning-record";
import { myLearning } from "./learning/load";

/**
 * "Professional learning: h hours in 2025-26" (H2; task 43), linking to the record page. The year is the school
 * year of the school's current cycle (pickCurrentCycle, task 31), not today's: the demo's records are in earlier
 * years than today's. With no current cycle the card just links to the page. Reads on the session client.
 */
export default async function LearningCard({ meId, schoolId }: { meId: string; schoolId: string | null }) {
  const supabase = await createClient();
  const { rows, cycles } = await myLearning(supabase, meId, schoolId, false);
  const year = schoolYear(pickCurrentCycle(cycles));

  return (
    <section className="tch-card pl-card">
      <h2>
        Professional learning
        {year ? (
          <>
            : <b>{hoursLabel(minutesInYear(rows, year))}</b> in {year}
          </>
        ) : null}
      </h2>
      <Link href="/dashboard/learning">Your record, by cycle and school year →</Link>
    </section>
  );
}
