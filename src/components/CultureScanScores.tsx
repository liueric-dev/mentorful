import { scoreRows, scoresMeta, type CultureScanScoresProps } from "@/lib/culture-scan-scores";

export type { CultureScanScoresProps };

/**
 * The school's four Culture Scan means (D2, S3) as a 2×2 grid of numbers, efficacy first, then structural,
 * relational and cognitive, with "Out of 6 · n respondents" under them. Presentational only: it fetches nothing,
 * and the caller supplies the heading (with the wave). Used by the teacher dashboard's "Your school" card.
 */
export default function CultureScanScores({ means, n, demoData = false }: CultureScanScoresProps) {
  const rows = scoreRows(means);
  return (
    <div className="scan-scores">
      <ul className="scan-grid">
        {rows.map((r) => (
          <li key={r.dimension} className={r.lead ? "scan-cell scan-cell-lead" : "scan-cell"}>
            <span className="scan-cell-label">{r.label}</span>
            <b>{r.text}</b>
          </li>
        ))}
      </ul>
      <p className="scan-meta">{scoresMeta(n)}</p>
      {demoData ? <p className="scan-note">Includes synthetic demo answers.</p> : null}
    </div>
  );
}
