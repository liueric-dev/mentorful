import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import PdCreditNote from "@/components/PdCreditNote";
import { learningCsv, learningCsvFilename } from "@/lib/learning-record";
import { loadLearningRecord } from "./load";
import { LearningTable, LearningTotals } from "./LearningTable";
import LearningDownload from "./LearningDownload";

export const dynamic = "force-dynamic";

export const metadata = { title: "My professional learning" };

/**
 * "My professional learning" (H2, H4; task 43): each submitted record the reader hosted or visited, with the
 * minutes credited (task 42's rule), totals per school year and cycle, a CSV and a print view. A record, not a
 * certificate: it claims no credit and names no sponsor. Session client only: the reader sees their own records
 * and nobody else's.
 */
export default async function LearningPage() {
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

  return (
    <>
      <SiteHeader />
      <main className="wrap tch pl">
        <header className="tch-head">
          <p className="mono tch-eyebrow">
            <Link href="/dashboard">Your dashboard</Link> · Professional learning
          </p>
          <h1>My professional learning</h1>
          <p className="pl-who">
            {record.teacher} · {record.school}
          </p>
        </header>

        <PdCreditNote />

        <section className="tch-card">
          <div className="tch-card-head">
            <h2>By school year</h2>
            <span className="mono">
              {record.rows.length} {record.rows.length === 1 ? "record" : "records"}
            </span>
          </div>
          <p className="tch-lede">
            Minutes credited from each record’s times: when you visit, the visit and the debrief; when you host, the
            debrief (the lesson is your normal teaching). A record without times shows no minutes.
          </p>
          <LearningTotals rows={record.rows} />
        </section>

        <section className="tch-card">
          <div className="tch-card-head">
            <h2>Your records</h2>
          </div>
          <LearningTable rows={record.rows} />
          <div className="pl-actions">
            <LearningDownload
              csv={learningCsv({ teacher: record.teacher, school: record.school }, record.rows)}
              filename={learningCsvFilename(today)}
            />
            <Link className="btn btn-ghost" href="/dashboard/learning/print">
              Print view
            </Link>
          </div>
        </section>
      </main>
    </>
  );
}
