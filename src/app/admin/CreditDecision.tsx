"use client";

import { useState, useTransition } from "react";
import { MAX_NOTE_LENGTH } from "@/lib/pd-credit";
import { decideCreditRequest } from "./actions";
import { useLeadTabs } from "./LeadershipTabs";

/**
 * Approve *m* minutes, or Return with a note, on one waiting PD hours request (tasks 48 and 50). "Return with a
 * note" opens the note field; "Return to *First name*" stays disabled until it has text, and a refusal keeps it.
 * A decision is final (decide_pd_credit_request() only takes a request still `sent`), so there is no Undo; its
 * message goes to the tabs' context (LeadNotes), since the request leaves the waiting list when the page refreshes.
 */
export default function CreditDecision({ requestId, first, minutes }: { requestId: string; first: string; minutes: number }) {
  const tabs = useLeadTabs();
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function decide(decision: "approve" | "return") {
    setError(null);
    const data = new FormData();
    data.set("request_id", requestId);
    data.set("decision", decision);
    if (decision === "return") data.set("note", note);
    start(async () => {
      const r = await decideCreditRequest(null, data);
      if (r && r.ok) {
        tabs?.addNote(
          `credit:${decision}:${requestId}`,
          decision === "approve"
            ? `Approved. ${first} sees it on My professional learning.`
            : `Returned with your note: “${note.trim()}” ${first} can change it and send again.`,
        );
      } else {
        setError(r && !r.ok ? r.error : "Couldn’t save the decision.");
      }
    });
  }

  const fieldId = `note-${requestId}`;
  return (
    <div className="ld-decide">
      {returning ? (
        <form
          className="ld-return"
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim()) decide("return");
          }}
        >
          <label htmlFor={fieldId}>What’s needed? {first} sees this note and can send again.</label>
          <textarea
            id={fieldId}
            className="field ld-field"
            rows={1}
            maxLength={MAX_NOTE_LENGTH}
            placeholder="For example: one visit is missing its debrief time"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="ld-actions">
            <button className="btn" type="submit" disabled={pending || !note.trim()}>
              {pending ? "Returning…" : `Return to ${first}`}
            </button>
            <button className="ld-plain" type="button" disabled={pending} onClick={() => setReturning(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="ld-actions">
          <button className="btn" type="button" disabled={pending} onClick={() => decide("approve")}>
            {pending ? "Approving…" : `Approve ${minutes} minutes`}
          </button>
          <button className="btn btn-ghost" type="button" disabled={pending} onClick={() => setReturning(true)}>
            Return with a note
          </button>
        </div>
      )}
      {error ? (
        <p className="tch-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
