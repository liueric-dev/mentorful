"use client";

import { useActionState } from "react";
import { MAX_NOTE_LENGTH } from "@/lib/pd-credit";
import { decideCreditRequest, type DecideState } from "./actions";

/**
 * Approve, or Return with a required note, on one waiting PD credit request (task 48). A client component only so
 * that a refusal shows beside the buttons and the typed note is kept; the decision is a server action.
 */
export default function CreditDecision({ requestId }: { requestId: string }) {
  const [approveState, approve, approving] = useActionState<DecideState, FormData>(decideCreditRequest, null);
  const [returnState, giveBack, returning] = useActionState<DecideState, FormData>(decideCreditRequest, null);
  const busy = approving || returning;
  const error =
    (approveState && !approveState.ok && approveState.error) || (returnState && !returnState.ok && returnState.error) || null;
  return (
    <div className="pd-decide">
      <form action={approve}>
        <input type="hidden" name="request_id" value={requestId} />
        <input type="hidden" name="decision" value="approve" />
        <button className="btn" type="submit" disabled={busy}>
          {approving ? "Approving…" : "Approve"}
        </button>
      </form>
      <form action={giveBack} className="pd-return-form">
        <input type="hidden" name="request_id" value={requestId} />
        <input type="hidden" name="decision" value="return" />
        <label htmlFor={`note-${requestId}`}>Return with a note (what’s needed)</label>
        <textarea id={`note-${requestId}`} name="note" required maxLength={MAX_NOTE_LENGTH} rows={2} />
        <button className="btn btn-ghost" type="submit" disabled={busy}>
          {returning ? "Returning…" : "Return"}
        </button>
      </form>
      {error ? (
        <p className="tch-error pd-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
