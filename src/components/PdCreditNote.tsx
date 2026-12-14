/**
 * "Ready for PD credit" (requirement H4; task 43): what Mentorful records and what a sponsor would add, without
 * promising credit or naming a sponsor. Shown on the teacher's record page and the lead's card on /admin.
 */
export default function PdCreditNote() {
  return (
    <aside className="pl-note" aria-label="Ready for PD credit">
      <p>
        <b>Ready for PD credit.</b> Mentorful records the dates and times that districts and state-approved
        sponsors need to award professional development hours. When your district approves Mentorful cycles for
        credit, these records can go straight to them, with no extra work for teachers.
      </p>
      <ol className="pl-steps">
        <li>Teacher records the visit</li>
        <li>Mentorful keeps the times</li>
        <li className="pl-step-district">
          Sponsor approves <span className="mono">with your district</span>
        </li>
        <li className="pl-step-district">
          Certificate <span className="mono">with your district</span>
        </li>
      </ol>
    </aside>
  );
}
