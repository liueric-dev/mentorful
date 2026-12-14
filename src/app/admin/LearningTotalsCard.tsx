import PdCreditNote from "@/components/PdCreditNote";
import type { LearningTotals } from "@/lib/learning-record";

const FEWER = "fewer than 5";

/**
 * /admin's "Professional learning" card (H3, H4; task 43) for the selected cycle (task 30's picker): records,
 * teacher-hours and teachers taking part, from professional_learning_totals() (script 043). Totals only (D4): no
 * teacher's own hours. A value the database hid (P1) reads "fewer than 5"; an error reads "isn't available".
 */
export default function LearningTotalsCard({
  totals,
  cycleName,
}: {
  totals: LearningTotals | null;
  cycleName: string | null;
}) {
  return (
    <section className="adm-card pl-admin">
      <div className="adm-card-head">
        <h2>Professional learning</h2>
        <span className="mono adm-count">{cycleName ?? "No cycle"}</span>
      </div>
      {totals ? (
        <>
          <div className="adm-part pl-admin-stats">
            <div className="adm-part-stat">
              <span className="mono">Records</span>
              <b>{totals.records}</b>
              <span className="adm-metric-note">
                submitted · {totals.withTimes === null ? FEWER : totals.withTimes} with times
              </span>
            </div>
            <div className="adm-part-stat">
              <span className="mono">Teacher-hours</span>
              <b className={totals.hours === null ? "adm-hidden" : undefined}>{totals.hours ?? FEWER}</b>
              <span className="adm-metric-note">from the recorded times</span>
            </div>
            <div className="adm-part-stat">
              <span className="mono">Teachers taking part</span>
              <b className={totals.teachers === null ? "adm-hidden" : undefined}>{totals.teachers ?? FEWER}</b>
              <span className="adm-metric-note">credited for a visit or a debrief</span>
            </div>
          </div>
          <p className="adm-foot">
            Totals only, from submitted records with a visit or debrief time: the visitor is credited the visit and
            the debrief, the host the debrief. Under 5 records or teachers, the hours and the count are hidden.
          </p>
        </>
      ) : (
        <p className="adm-foot">
          {cycleName ? "Professional learning totals aren’t available right now." : "No cycle to report on yet."}
        </p>
      )}
      <PdCreditNote />
    </section>
  );
}
