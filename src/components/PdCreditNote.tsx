import { CREDIT_STEPS } from "@/lib/pd-credit";

/**
 * "How PD hours work here" (was "How PD credit works here"; task 50) (requirement H4, changed by task 48 for H7): the four steps, from logging a visit to
 * the district or sponsor's own decision. It promises no credit and names no sponsor. Shown on the teacher's
 * record page.
 */
export default function PdCreditNote() {
  return (
    <aside className="pl-note pd-howto" aria-label="How PD hours work here">
      <h2>How PD hours work here</h2>
      <ol className="pd-steps">
        {CREDIT_STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </aside>
  );
}
