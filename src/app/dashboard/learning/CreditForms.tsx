"use client";

import { useActionState } from "react";
import { sendCreditRequest, withdrawCreditRequest, type CreditActionState } from "./actions";

/**
 * "Send to my school lead" (task 48). A client component only so that a refusal shows beside the button and the
 * review panel stays open; the send itself is a server action on the session client.
 */
export function SendCreditForm({ cycleId, cancelHref }: { cycleId: string; cancelHref: string }) {
  const [state, send, sending] = useActionState<CreditActionState, FormData>(sendCreditRequest, null);
  return (
    <form action={send} className="pd-actions">
      <input type="hidden" name="cycle_id" value={cycleId} />
      <button className="btn" type="submit" disabled={sending}>
        {sending ? "Sending…" : "Send to my school lead"}
      </button>
      <a className="btn btn-ghost" href={cancelHref}>
        Cancel
      </a>
      {state && !state.ok ? (
        <p className="tch-error pd-error" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

/** "Withdraw" on a sent request (task 48). */
export function WithdrawCreditForm({ requestId, cycleId }: { requestId: string; cycleId: string }) {
  const [state, withdraw, withdrawing] = useActionState<CreditActionState, FormData>(withdrawCreditRequest, null);
  return (
    <form action={withdraw} className="pd-inline-form">
      <input type="hidden" name="request_id" value={requestId} />
      <input type="hidden" name="cycle_id" value={cycleId} />
      <button className="btn btn-ghost btn-small" type="submit" disabled={withdrawing}>
        {withdrawing ? "Withdrawing…" : "Withdraw"}
      </button>
      {state && !state.ok ? (
        <p className="tch-error pd-error" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
