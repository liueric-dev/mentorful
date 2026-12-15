"use client";

import { useState, useTransition } from "react";
import { approvePairing, rejectPairing } from "./pairings/actions";
import { useLeadTabs } from "./LeadershipTabs";

/**
 * "Pair them" / "Dismiss" on one pairing suggestion in Approvals (C3, task 50): the existing approvePairing /
 * rejectPairing actions (pending only, so a second click can't overturn a decision) and their refusal messages.
 * The result goes to the tabs' context, since the suggestion leaves the list when the page refreshes.
 */
export default function SuggestionReview({ pairingId, names }: { pairingId: string; names: string }) {
  const tabs = useLeadTabs();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [which, setWhich] = useState<"pair" | "dismiss" | null>(null);

  function review(decision: "pair" | "dismiss") {
    setError(null);
    setWhich(decision);
    const data = new FormData();
    data.set("pairing_id", pairingId);
    start(async () => {
      const r = decision === "pair" ? await approvePairing(null, data) : await rejectPairing(null, data);
      if (r && r.ok) {
        tabs?.addNote(
          `pair:${decision}:${pairingId}`,
          decision === "pair" ? `Paired: ${names}.` : `Dismissed the suggestion for ${names}.`,
        );
      } else {
        setError(r && !r.ok ? r.error : "Couldn’t save the decision.");
      }
    });
  }

  return (
    <div className="ld-decide">
      <div className="ld-actions">
        <button className="btn" type="button" disabled={pending} onClick={() => review("pair")}>
          {pending && which === "pair" ? "Pairing…" : "Pair them"}
        </button>
        <button className="btn btn-ghost" type="button" disabled={pending} onClick={() => review("dismiss")}>
          {pending && which === "dismiss" ? "Dismissing…" : "Dismiss"}
        </button>
      </div>
      {error ? (
        <p className="tch-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
