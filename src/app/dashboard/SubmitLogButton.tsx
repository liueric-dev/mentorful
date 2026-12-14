"use client";

import { useActionState } from "react";
import { submitLog, type ActionResult } from "./actions";

/**
 * "Submit this entry" on a draft. A client component only so that a refusal
 * (a draft with no domain or strategic tag, V2) is shown beside the entry as a
 * readable message instead of an error page.
 */
export default function SubmitLogButton({ logId }: { logId: string }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(submitLog, null);

  return (
    <form action={action} className="tch-submit">
      <input type="hidden" name="log_id" value={logId} />
      <button className="btn btn-ghost" type="submit" disabled={pending}>
        {pending ? "Submitting…" : "Submit this entry"}
      </button>
      {state && !state.ok ? (
        <p className="tch-error" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
