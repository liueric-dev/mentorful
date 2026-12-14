import Link from "next/link";
import CultureScanScores from "@/components/CultureScanScores";
import { scanCardFromLoad } from "@/lib/report/scan-card";
import type { ReportLoad } from "@/lib/report/load";

/**
 * `/admin`'s Culture Scan card (task 32, D2): the lagging indicator beside the leading ones. It shows the survey
 * `/report` shows, from the aggregate the page already loaded (`loadReportStats`: the session client,
 * `chooseReportSurvey`, `culture_scan_aggregate()`), so it fetches nothing itself. Means only; the correlations
 * and the network stay on `/report`, which the card links to in every state.
 */
export default function AdminScanCard({ report }: { report: ReportLoad }) {
  const card = scanCardFromLoad(report);
  return (
    <section className="adm-card adm-scan-card">
      <div className="adm-card-head">
        <h2>Culture Scan</h2>
        {card.label ? <span className="mono adm-count">{card.label}</span> : null}
      </div>
      {card.kind === "scores" ? (
        <CultureScanScores {...card.scores} />
      ) : (
        <p className="adm-scan-state">{card.text}</p>
      )}
      <p className="adm-foot">
        School-wide, not by cycle. <Link href="/report">Open the report →</Link>
      </p>
    </section>
  );
}
