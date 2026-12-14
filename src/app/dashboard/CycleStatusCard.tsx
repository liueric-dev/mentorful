import type { CycleStatus } from "@/lib/cycle-status";

/** `cycles` dates are Postgres `date`s; shown as written, never shifted by a time zone. */
function showDate(d: string | null) {
  if (!d) return null;
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * The teacher's own status in the school's current cycle (requirement T1, task 31): hosted, visited and debrief
 * written, worked out on the page by `cycleStatus` (src/lib/cycle-status.ts). Presentational only. Nobody else's
 * status is shown (T3).
 */
export default function CycleStatusCard({
  cycle,
  status,
}: {
  cycle: { name: string; starts_at: string | null; ends_at: string | null } | null;
  status: CycleStatus | null;
}) {
  if (!cycle) {
    return (
      <section className="tch-card tch-cycle">
        <h2>This cycle</h2>
        <p className="tch-empty">Your school has no cycle yet.</p>
      </section>
    );
  }

  const start = showDate(cycle.starts_at);
  const end = showDate(cycle.ends_at);
  const dates = start && end ? `${start} – ${end}` : start ? `From ${start}` : end ? `Until ${end}` : null;

  const ticks: [string, boolean][] = status
    ? [
        ["Hosted", status.hosted],
        ["Visited", status.visited],
        ["Debrief written", status.debrief],
      ]
    : [];

  return (
    <section className="tch-card tch-cycle" aria-label="Your cycle status">
      <div className="tch-cycle-head">
        <h2>{cycle.name}</h2>
        {dates ? <span className="mono">{dates}</span> : null}
      </div>

      {!status?.paired ? (
        <p className="tch-empty">No pairing in this cycle yet.</p>
      ) : (
        <>
          <ul className="tch-ticks">
            {ticks.map(([label, done]) => (
              <li key={label} className={done ? "tch-tick is-done" : "tch-tick"}>
                <span className="tch-tick-mark" aria-hidden="true" />
                <span className="tch-tick-label">{label}</span>
                <span className="tch-tick-state">{done ? "Done" : "Not yet"}</span>
              </li>
            ))}
          </ul>
          {status.complete ? <p className="tch-cycle-done">All three done.</p> : null}
        </>
      )}
    </section>
  );
}
