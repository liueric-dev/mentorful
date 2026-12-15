import Link from "next/link";
import { showCycleDate } from "@/lib/cycles";
import CreditRecordsTable, { partText } from "@/components/CreditRecordsTable";
import type { LearningRow } from "@/lib/learning-record";
import {
  CREDIT_PROMISE,
  leadsSentence,
  minutesAndHours,
  partnersSentence,
  type CycleCredit,
} from "@/lib/pd-credit";
import { SendCreditForm, WithdrawCreditForm } from "./CreditForms";

/**
 * The record page's cycles (H2, H7; task 48): one section per cycle with its records, its PD credit chip and
 * line, and what the teacher can do next (review and send, withdraw, send again). Server-rendered; the review
 * panel opens with `?review=<cycle id>#cycle-<id>`. The lead will see exactly the review panel's rows.
 */

export function reviewHref(cycleId: string) {
  return `/dashboard/learning?review=${cycleId}#cycle-${cycleId}`;
}

export function CreditChip({ credit }: { credit: Pick<CycleCredit, "chip" | "tone"> }) {
  return <span className={`pd-chip pd-chip-${credit.tone}`}>{credit.chip}</span>;
}

function RowsTable({ rows }: { rows: readonly LearningRow[] }) {
  return (
    <div className="pl-table-wrap">
      <table className="pl-table pd-table">
        <thead>
          <tr>
            <th scope="col">Role</th>
            <th scope="col">Partner</th>
            <th scope="col">Visit</th>
            <th scope="col">Debrief</th>
            <th scope="col" className="pl-num">
              Minutes
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.logId}>
              <td>{r.role === "visited" ? "You visited" : "You hosted"}</td>
              <td>{r.partner}</td>
              <td>{r.visit ? partText(r.visit.date, r.visit.start, r.visit.end) : "—"}</td>
              <td>{r.debrief ? partText(r.debrief.date, r.debrief.start, r.debrief.end) : "—"}</td>
              <td className="pl-num">{r.minutes === null ? "—" : Math.round(r.minutes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReviewPanel({ credit, leads }: { credit: CycleCredit; leads: readonly string[] }) {
  const total = credit.review.reduce((s, r) => s + r.minutes, 0);
  const partners = partnersSentence(credit.review);
  return (
    <section className="pd-review" aria-label={`Send ${credit.cycleName} for PD credit`}>
      <p className="mono pd-eyebrow">Send for PD credit</p>
      <h3>
        {credit.cycleName} · {total} minutes
      </h3>
      <p>{leadsSentence(leads)}</p>
      <div className="pd-review-box">
        <CreditRecordsTable records={credit.review} />
        <p className="pd-total">
          <span>Total</span>
          <b>{minutesAndHours(total)}</b>
        </p>
      </div>
      <ul className="pd-review-notes">
        <li>Never what either of you wrote, the domain or the tags.</li>
        {partners ? <li>{partners}</li> : null}
        <li>{CREDIT_PROMISE}</li>
      </ul>
      <SendCreditForm cycleId={credit.cycleId} cancelHref={`/dashboard/learning#cycle-${credit.cycleId}`} />
    </section>
  );
}

/** One cycle of the record page. `credit` is null when PD credit isn't set up on the site yet (051). */
export function CycleSection({
  rows,
  credit,
  cycleName,
  cycleId,
  schoolYear,
  reviewing,
  leads,
}: {
  rows: readonly LearningRow[];
  credit: CycleCredit | null;
  cycleName: string;
  cycleId: string;
  schoolYear: string | null;
  reviewing: boolean;
  leads: readonly string[];
}) {
  const minutes = rows.reduce((s, r) => s + (r.minutes === null ? 0 : Math.round(r.minutes)), 0);
  if (credit && reviewing && credit.canSend) {
    return (
      <div id={`cycle-${cycleId}`} className="pd-anchor">
        <ReviewPanel credit={credit} leads={leads} />
      </div>
    );
  }
  const s = credit?.state;
  return (
    <section id={`cycle-${cycleId}`} className="tch-card pd-cycle">
      <div className="pd-cycle-head">
        <h3>{cycleName}</h3>
        <span className="pd-cycle-meta">
          {schoolYear ? `${schoolYear} · ` : ""}
          {minutes} min
        </span>
        {credit ? <CreditChip credit={credit} /> : null}
      </div>
      <RowsTable rows={rows} />
      {credit && s ? (
        <div className="pd-cycle-foot">
          {s.kind === "not-sent" ? (
            <>
              <Link className="btn" href={reviewHref(cycleId)}>
                Review and send for PD credit
              </Link>
              <span className="pd-line">
                {credit.endsAt ? `${cycleName} ended ${showCycleDate(credit.endsAt)}.` : `${cycleName} has ended.`}
              </span>
            </>
          ) : s.kind === "sent" ? (
            <>
              <span className="pd-line">{credit.line}</span>
              <WithdrawCreditForm requestId={s.request.id} cycleId={cycleId} />
            </>
          ) : s.kind === "approved" ? (
            <>
              <span className="pd-line">
                {credit.line} Your district or sponsor decides the credit itself.
              </span>
              {credit.canSend ? (
                <Link className="btn btn-ghost" href={reviewHref(cycleId)}>
                  Review and send for PD credit
                </Link>
              ) : null}
            </>
          ) : s.kind === "returned" ? (
            <div className="pd-returned">
              <p className="pd-note">
                <b>{credit.line}</b> “{s.request.note}”
              </p>
              <p className="pd-line">
                Submitted records and their times can’t be changed. Send them again as they are, or once you’ve
                added a record.
              </p>
              {credit.canSend ? (
                <Link className="btn" href={reviewHref(cycleId)}>
                  Review and send again
                </Link>
              ) : null}
            </div>
          ) : (
            <span className="pd-line">{credit.line}</span>
          )}
        </div>
      ) : null}
    </section>
  );
}
