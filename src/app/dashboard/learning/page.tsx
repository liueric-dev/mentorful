import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import PdCreditNote from "@/components/PdCreditNote";
import { learningCsv, learningCsvFilename } from "@/lib/learning-record";
import { cyclesNewestFirst } from "@/lib/cycles";
import { creditByCycle } from "@/lib/pd-credit";
import { loadLearningRecord } from "./load";
import { LearningTotals } from "./LearningTable";
import LearningDownload from "./LearningDownload";
import { CycleSection } from "./CreditViews";

export const dynamic = "force-dynamic";

export const metadata = { title: "My professional learning" };

/**
 * "My professional learning" (H2, H4; task 43): each submitted record the reader hosted or visited, with the
 * minutes credited (task 42's rule), totals per school year and cycle, a CSV and a print view. A record, not a
 * certificate: it claims no credit and names no sponsor. Session client only: the reader sees their own records
 * and nobody else's.
 *
 * Since task 48 (H7) the records are grouped by cycle, each with its PD credit status; an ended cycle's hours can
 * be sent to the school lead after a review step (`?review=<cycle id>`). Without script 051 on the site the
 * cycles show no status and nothing can be sent. The CSV and the print view are unchanged.
 */
export default async function LearningPage({
  searchParams,
}: {
  searchParams: Promise<{ review?: string | string[] }>;
}) {
  const { review } = await searchParams;
  const record = await loadLearningRecord("/dashboard/learning");

  if (!record.linked) {
    return (
      <>
        <SiteHeader />
        <main className="wrap tch-denied">
          <h1>My professional learning</h1>
          <p>
            No teacher profile is linked to {record.email ?? "your account"}. Ask your school lead to add you to the
            roster.
          </p>
        </main>
      </>
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const credits = record.requests
    ? creditByCycle({ rows: record.rows, cycles: record.cycles, requests: record.requests, today, schoolId: record.schoolId })
    : null;
  // Cycles with records, newest first; records of an unknown cycle last.
  const cycleIds = cyclesNewestFirst(record.cycles.filter((c) => record.rows.some((r) => r.cycleId === c.id))).map(
    (c) => c.id
  );
  const orphans = record.rows.filter((r) => !r.cycleId || !cycleIds.includes(r.cycleId));
  const reviewing = typeof review === "string" ? review : null;

  return (
    <>
      <SiteHeader />
      <main className="wrap tch pl">
        <header className="tch-head pd-head">
          <div>
            <p className="mono tch-eyebrow">
              <Link href="/dashboard">Your dashboard</Link> · Professional learning
            </p>
            <h1>My professional learning</h1>
            <p className="pl-who">
              {record.teacher} · {record.school}
            </p>
          </div>
          <p className="pd-lede">
            Each visit you hosted or made, with its minutes.
            {credits ? " Send a finished cycle’s hours to your school lead for PD credit." : null}
          </p>
        </header>

        <div className="pd-layout">
          <div className="pd-main">
            <h2 className="pd-h2">Your records, by cycle</h2>
            {record.rows.length === 0 ? (
              <p className="tch-empty">No submitted records yet. A record appears here once it is submitted.</p>
            ) : null}
            {cycleIds.map((id) => {
              const rows = record.rows.filter((r) => r.cycleId === id);
              return (
                <CycleSection
                  key={id}
                  rows={rows}
                  credit={credits?.find((c) => c.cycleId === id) ?? null}
                  cycleName={rows[0]?.cycleName ?? "A cycle"}
                  cycleId={id}
                  schoolYear={rows[0]?.schoolYear ?? null}
                  reviewing={reviewing === id}
                  leads={record.leads}
                />
              );
            })}
            {orphans.length ? (
              <CycleSection
                rows={orphans}
                credit={null}
                cycleName="Other records"
                cycleId="other"
                schoolYear={null}
                reviewing={false}
                leads={record.leads}
              />
            ) : null}
          </div>

          <aside className="pd-side">
            <section className="tch-card">
              <h2 className="mono side-label">By school year</h2>
              <p className="tch-lede">
                Minutes from each record’s times: when you visit, the visit and the debrief; when you host, the
                debrief (the lesson is your normal teaching). A record without times shows no minutes.
              </p>
              <LearningTotals rows={record.rows} />
            </section>
            {/* The steps describe sending to the lead, so they show only where requests can be sent (051). */}
            {credits ? <PdCreditNote /> : null}
            <div className="pl-actions pd-side-actions">
              <LearningDownload
                csv={learningCsv({ teacher: record.teacher, school: record.school }, record.rows)}
                filename={learningCsvFilename(today)}
              />
              <Link className="btn btn-ghost" href="/dashboard/learning/print">
                Print view
              </Link>
            </div>
          </aside>
        </div>

        <p className="pd-back">
          <Link href="/dashboard">← Back to your dashboard</Link>
        </p>
      </main>
    </>
  );
}
