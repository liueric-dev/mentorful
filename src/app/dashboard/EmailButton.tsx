"use client";

import { useState } from "react";

/** The envelope drawn in the button. */
function Envelope() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="vc-icon">
      <rect x="1.5" y="3" width="13" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M2 4l6 5 6-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * "Email *First name*" on a visit card (T5, T7; task 46): a mailto: link to the partner's school address, which
 * `my_partner_emails()` (script 047) gives the page for partners only. The page renders it only when it has an
 * address.
 *
 * In the demo school the seed's addresses are samples on the original deployment's domain, so the page passes no
 * address and the button opens no mail: it says why instead.
 */
export default function EmailButton({ firstName, email, demo }: { firstName: string; email?: string; demo: boolean }) {
  const [noted, setNoted] = useState(false);

  if (demo) {
    return (
      <>
        <button type="button" className="vc-btn vc-btn-ghost" onClick={() => setNoted(true)}>
          <Envelope />
          Email {firstName}
        </button>
        {noted ? (
          <p className="vc-demo-note" role="status">
            In the demo, colleagues&apos; addresses are samples, so no email opens.
          </p>
        ) : null}
      </>
    );
  }

  if (!email) return null;
  return (
    <a className="vc-btn vc-btn-ghost" href={`mailto:${encodeURI(email)}`}>
      <Envelope />
      Email {firstName}
    </a>
  );
}
