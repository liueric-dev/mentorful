import CultureScanScores from "@/components/CultureScanScores";
import { schoolScanProps, type SchoolScan } from "@/lib/school-scan";
import { HIDDEN_COUNT, themesView, type SchoolThemes } from "@/lib/school-themes";

/**
 * "Your school" in the dashboard's sidebar (task 46): the released Culture Scan means (T2, task 33; script 039) and
 * the current cycle's themes (T2, task 41; script 042) in one compact card, both totals only. The page hides it
 * when it has neither. A newer survey that closed under the floor gets one line, so an old result isn't read as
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
                <ul className="ys-chips">
                  {view.strengths.map((s) => (
                    <li key={s.label}>
                      {s.label} · {s.count}
                    </li>
                  ))}
                </ul>
              ) : null}
              {view.otherLine ? <p className="ys-fine">{view.otherLine}</p> : null}
              <ul className="tch-themes-list ys-domains">
                {view.domains.map((d) => (
                  <li key={d.label}>
                    <span>{d.label}</span>
                    <span className={d.text === HIDDEN_COUNT ? "mono tch-themes-hidden" : "mono"}>{d.text}</span>
                  </li>
                ))}
              </ul>
              <p className="ys-fine">
                From the preset strength tags and domains on {view.submitted} submitted records. Nothing anyone
                wrote is shown, and neither is a count under 5.
              </p>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
