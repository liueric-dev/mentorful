"use client";

import { useActionState } from "react";
import { approvePairing, rejectPairing, type ReviewState } from "./actions";

/**
 * Approve / Reject on one request. A client component only so that a refusal
 * (already handled, not your school) shows beside the row as a readable message.
 */
export default function ReviewButtons({ pairingId }: { pairingId: string }) {
  const [approveState, approve, approving] = useActionState<ReviewState, FormData>(approvePairing, null);
  const [rejectState, reject, rejecting] = useActionState<ReviewState, FormData>(rejectPairing, null);
  const busy = approving || rejecting;
  const error =
    (approveState && !approveState.ok && approveState.error) ||
    (rejectState && !rejectState.ok && rejectState.error) ||
    null;

  return (
    <div className="pr-review">
      <div className="pr-actions">
        <form action={approve}>
          <input type="hidden" name="pairing_id" value={pairingId} />
          <button className="btn" type="submit" disabled={busy}>
            {approving ? "Approving…" : "Approve"}
          </button>
        </form>
        <form action={reject}>
          <input type="hidden" name="pairing_id" value={pairingId} />
          <button className="btn btn-ghost" type="submit" disabled={busy}>
            {rejecting ? "Rejecting…" : "Reject"}
          </button>
        </form>
      </div>
      {error ? (
        <p className="tch-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
