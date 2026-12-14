import { scoreRows, scoresMeta, type CultureScanScoresProps } from "@/lib/culture-scan-scores";

export type { CultureScanScoresProps };

/**
 * The school's four Culture Scan means (D2, S3): efficacy first and larger, then structural, relational and
 * cognitive, each with a bar on the 1-6 scale. Presentational only: it fetches nothing, and the caller supplies
 * the heading and any link. Used on `/admin` (task 32) and the teacher's dashboard (task 33).
 */
export default function CultureScanScores({ means, n, wave, demoData = false }: CultureScanScoresProps) {
  const rows = scoreRows(means);
  return (
    <div className="scan-scores">
      <ul className="scan-list">
        {rows.map((r) => (
          <li key={r.dimension} className={r.lead ? "scan-score scan-score-lead" : "scan-score"}>
            <div className="scan-score-top">
              <span className="scan-score-label">{r.label}</span>
              <b>
                {r.text}
                <span className="scan-of"> of 6</span>
              </b>
            </div>
            <div className="scan-track" aria-hidden>
              <i style={{ width: `${r.barPercent}%` }} />
            </div>
          </li>
        ))}
      </ul>
      <p className="scan-meta mono">{scoresMeta(n, wave)}</p>
      {demoData ? (
        <p className="scan-note">Includes demo data: synthetic answers, not real staff responses.</p>
      ) : null}
    </div>
  );
}
