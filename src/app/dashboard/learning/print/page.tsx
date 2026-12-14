import Link from "next/link";
import { loadLearningRecord } from "../load";
import { LearningTable, LearningTotals } from "../LearningTable";
import PrintButton from "./PrintButton";

export const dynamic = "force-dynamic";

export const metadata = { title: "Professional learning record" };

/**
 * The record's print view (H2; task 43): the same table as /dashboard/learning with the teacher's name and the
 * school, and nothing else to print. A record, not a certificate.
 */
export default async function LearningPrintPage() {
  const record = await loadLearningRecord("/dashboard/learning/print");

  if (!record.linked) {
    return (
      <main className="wrap pl-print">
        <h1>Professional learning record</h1>
        <p>No teacher profile is linked to {record.email ?? "your account"}.</p>
      </main>
    );
  }

  const printed = new Date().toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return (
    <main className="wrap pl-print">
      <div className="pl-noprint pl-actions">
        <PrintButton />
        <Link className="btn btn-ghost" href="/dashboard/learning">
          Back
        </Link>
      </div>
      <h1>Professional learning record</h1>
      <dl className="pl-meta">
        <dt>Teacher</dt>
        <dd>{record.teacher}</dd>
        <dt>School</dt>
        <dd>{record.school}</dd>
        <dt>Printed</dt>
        <dd>{printed}</dd>
      </dl>
      <LearningTable rows={record.rows} />
      <h2>Totals</h2>
      <LearningTotals rows={record.rows} />
      <p className="pl-fine">
        Minutes from the recorded times: the visitor is credited the visit and the debrief, the host the debrief.
        This is a record of activity, not a certificate of credit.
      </p>
    </main>
  );
}
