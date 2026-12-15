import CultureScanScores from "@/components/CultureScanScores";
import { schoolScanProps, type SchoolScan } from "@/lib/school-scan";
import { splitStrengths, themesView, type SchoolThemes } from "@/lib/school-themes";

/**
 * "Your school" in the dashboard's sidebar (task 46): the released Culture Scan means (T2, task 33; script 039) and
 * the current cycle's strengths (T2, task 41; script 042) in one compact card, both totals only. Kept short so the
 * sidebar ends near the main column (2026-12-15): the means as a 2×2 grid, three strengths then "+N more", and no
 * domain list (`school_themes()` still returns the domains). The page hides it when it has neither. A newer survey that closed under the floor gets one line, so an old result isn't read as
 * the latest. Presentational: the page reads and checks the data.
 */
export default function YourSchoolCard({
  scan,
  themes,
  cycleName,
  unreleasedWave,
}: {
  scan: SchoolScan | null;
  themes: SchoolThemes | null;
  cycleName: string | null;
  unreleasedWave: number | null;
}) {
  const view = themes ? themesView(themes) : null;

  return (
    <section className="tch-card side-card ys-card">
      <h2>Your school</h2>

      {scan ? (
        <div className="ys-block">
          <h3 className="mono side-label">
            Culture Scan{scan.wave !== null ? `, wave ${scan.wave}` : ""}
          </h3>
          <CultureScanScores {...schoolScanProps(scan)} />
        </div>
      ) : null}
      {unreleasedWave !== null ? (
        <p className="ys-unreleased">Wave {unreleasedWave} closed without enough answers for a result.</p>
      ) : null}

      {view && cycleName ? (
        <div className="ys-block">
          <h3 className="mono side-label">Noticed in {cycleName}</h3>
          {view.kind === "few" ? (
            <p className="tch-empty">
              Fewer than 5 records have been submitted in {cycleName} yet, so there’s nothing to show.
            </p>
          ) : (
            <>
              {view.strengths.length > 0 ? (
                <StrengthChips strengths={view.strengths} />
              ) : view.otherLine ? (
                <p className="ys-fine">{view.otherLine}</p>
              ) : null}
              <p className="ys-fine">
                From preset tags on {view.submitted} submitted records. Counts under 5 aren’t shown.
              </p>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}

function Chips({ strengths }: { strengths: { label: string; count: number }[] }) {
  return (
    <ul className="ys-chips">
      {strengths.map((s) => (
        <li key={s.label}>
          {s.label} · {s.count}
        </li>
      ))}
    </ul>
  );
}

/** The first three strengths, the rest behind "+N more". */
function StrengthChips({ strengths }: { strengths: { label: string; count: number }[] }) {
  const { first, more } = splitStrengths(strengths);
  return (
    <>
      <Chips strengths={first} />
      {more.length > 0 ? (
        <details className="ys-more">
          <summary>+{more.length} more</summary>
          <Chips strengths={more} />
        </details>
      ) : null}
    </>
  );
}
