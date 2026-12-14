import { HIDDEN_COUNT, themesView, type SchoolThemes } from "@/lib/school-themes";

/**
 * "What our school is noticing" (requirement T2, task 41): for the school's current cycle, how many submitted
 * records carry each preset strength tag and how many are in each concern domain, from `school_themes()` (script
 * 042) on the session client. Fixed labels only, never what anyone wrote; a count under 5 isn't shown (P1).
 * Presentational only: the page reads and checks the totals (`parseSchoolThemes`).
 */
export default function SchoolThemesCard({ cycleName, themes }: { cycleName: string; themes: SchoolThemes }) {
  const view = themesView(themes);

  return (
    <section className="tch-card tch-themes">
      <div className="tch-card-head">
        <h2>What our school is noticing</h2>
        <span className="mono">{cycleName}</span>
      </div>

      {view.kind === "few" ? (
        <p className="tch-empty">
          Fewer than 5 records have been submitted in {cycleName} yet, so there’s nothing to show.
        </p>
      ) : (
        <>
          <p className="tch-lede">
            From the preset strength tags and domains on the school’s {view.submitted} submitted records this
            cycle. Nothing anyone wrote is shown, and neither is a count under 5.
          </p>
          <div className="tch-themes-cols">
            <div>
              <h3 className="mono">Strengths noticed</h3>
              {view.strengths.length > 0 ? (
                <ul className="tch-themes-list">
                  {view.strengths.map((s) => (
                    <li key={s.label}>
                      <span>{s.label}</span>
                      <span className="mono">{s.count}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {view.otherLine ? <p className="tch-themes-other">{view.otherLine}</p> : null}
            </div>
            <div>
              <h3 className="mono">Domains worked on</h3>
              <ul className="tch-themes-list">
                {view.domains.map((d) => (
                  <li key={d.label}>
                    <span>{d.label}</span>
                    <span className={d.text === HIDDEN_COUNT ? "mono tch-themes-hidden" : "mono"}>{d.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
