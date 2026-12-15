"use client";

import { useState, useTransition, type FormEvent } from "react";
import { requestPairing, type RequestPairingState } from "./pairing-actions";
import { CONCERN_DOMAINS, DOMAIN_LABEL } from "@/lib/domains";
import { DIRECTIONS, type Direction } from "@/lib/pairings";

type Colleague = { id: string; name: string; department: string | null };

/**
 * Ask for a pairing (requirement C3). A disclosure, like "Log a conversation".
 * The request waits for the school lead; the server picks the cycle.
 *
 * Since task 46 it sits on an empty visit card: `direction` fixes who visits
 * (the card's role) and `summary` is the card's button ("Ask to visit a
 * colleague"). Without them it asks for the direction, as before.
 *
 * Submitted with onSubmit rather than `action={...}` (as CycleForm is): React
 * resets a form after an action, which would wipe the choices whenever the
 * server refuses the request. Here the form is cleared only once it is sent.
 */
export default function PairingRequestForm({
  colleagues,
  defaultTag,
  direction,
  summary = "Ask for a pairing",
}: {
  colleagues: Colleague[];
  defaultTag: string;
  /** "visit": I visit theirs; "host": they visit my classroom. */
  direction?: Direction;
  summary?: string;
}) {
  const [state, setState] = useState<RequestPairingState>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    startTransition(async () => {
      const result = await requestPairing(data);
      setState(result);
      if (result?.ok) form.reset();
    });
  }

  if (colleagues.length === 0) {
    return <p className="tch-empty">There’s nobody else on your school’s roster to pair with yet.</p>;
  }

  return (
    <details className="tch-log vc-ask">
      <summary>{summary}</summary>

      <form onSubmit={submit} className="tch-form">
        <div className="tch-row">
          <label>
            <span className="mono">Colleague</span>
            <select name="colleague_id" className="field" required defaultValue="">
              <option value="" disabled>
                Choose a colleague
              </option>
              {colleagues.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.department ? ` · ${c.department}` : ""}
                </option>
              ))}
            </select>
          </label>

          {direction ? (
            <input type="hidden" name="direction" value={direction} />
          ) : (
            <label>
              <span className="mono">Who visits</span>
              <select name="direction" className="field" required defaultValue="host">
                {(Object.keys(DIRECTIONS) as Direction[]).map((d) => (
                  <option key={d} value={d}>
                    {DIRECTIONS[d]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="tch-row">
          <label>
            <span className="mono">Domain</span>
            <select name="domain" className="field" required defaultValue="">
              <option value="" disabled>
                Choose a domain
              </option>
              {CONCERN_DOMAINS.map((d) => (
                <option key={d} value={d}>
                  {DOMAIN_LABEL[d]}
                </option>
              ))}
            </select>
          </label>

          {/* Required, prefilled with the cycle's strategic priority, editable. */}
          <label>
            <span className="mono">Strategic tag</span>
            <input name="strategic_tag" className="field" required defaultValue={defaultTag} />
          </label>
        </div>

        <div className="tch-form-foot">
          <button className="btn" type="submit" disabled={pending}>
            {pending ? "Sending…" : "Send to your school lead"}
          </button>
        </div>

        {state && !state.ok ? (
          <p className="tch-error" role="alert">
            {state.error}
          </p>
        ) : null}
        {state && state.ok ? (
          <p className="tch-ok" role="status">
            Asked for a pairing with {state.colleague}. It’s waiting for your school lead.
          </p>
        ) : null}
      </form>
    </details>
  );
}
