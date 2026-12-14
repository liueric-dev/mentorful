"use client";

import { useState, useTransition, type FormEvent } from "react";
import { createLog, type ActionResult } from "./actions";
import LogFields from "./LogFields";

type PairOption = { id: string; partnerName: string; domain: string | null; defaultTag: string };

/**
 * Log a conversation. Deliberately a disclosure rather than a separate route:
 * the journal is the context for writing another entry, and a teacher with two
 * minutes between classes should not have to navigate anywhere.
 *
 * Saves as a DRAFT. 011's insert policy requires status = 'draft', so a log
 * becomes a record in two deliberate steps rather than one — which also means
 * a half-written thought is never posted to the pair by accident.
 *
 * Submitted with onSubmit rather than `action={...}` (as CycleForm is): React
 * resets a form after an action, which wiped what the teacher typed whenever
 * the server refused it (V10). Here the form is cleared only once it is saved.
 */
export default function LogConversationForm({ pairs }: { pairs: PairOption[] }) {
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  // Bumped after a save to remount the form empty. (form.reset() would also
  // reset the controlled domain select behind React's back.)
  const [formKey, setFormKey] = useState(0);

  const [pairingId, setPairingId] = useState(pairs[0]?.id ?? "");
  const pair = pairs.find((p) => p.id === pairingId) ?? pairs[0];
  // V12: the domain starts at the chosen pairing's and follows the partner.
  const [domain, setDomain] = useState(pair?.domain ?? "");
  // V3: optional; kept when the partner or domain changes, cleared once saved.
  const [strengthTags, setStrengthTags] = useState<string[]>([]);

  if (pairs.length === 0) {
    return (
      <p className="tch-empty">
        You aren’t in a pairing this cycle, so there’s nobody to log a conversation with yet.
      </p>
    );
  }

  function choosePartner(id: string) {
    setPairingId(id);
    setDomain(pairs.find((p) => p.id === id)?.domain ?? "");
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await createLog(data);
      setState(result);
      if (result.ok) {
        setFormKey((k) => k + 1);
        setDomain(pair.domain ?? "");
        setStrengthTags([]);
      }
    });
  }

  return (
    <details className="tch-log">
      <summary>Log a conversation</summary>

      <form key={formKey} onSubmit={submit} className="tch-form">
        <LogFields
          domain={domain}
          onDomainChange={setDomain}
          // Keyed on the pairing so choosing another partner restarts the tag
          // from that pairing's default (V2).
          tagKey={pair.id}
          defaultTag={pair.defaultTag}
          strengthTags={strengthTags}
          onStrengthTagsChange={setStrengthTags}
          before={
            <label>
              <span className="mono">With</span>
              <select
                name="pairing_id"
                className="field"
                required
                value={pair.id}
                onChange={(e) => choosePartner(e.target.value)}
              >
                {pairs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.partnerName}
                  </option>
                ))}
              </select>
            </label>
          }
        />

        <div className="tch-form-foot">
          <button className="btn" type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save draft"}
          </button>
          <span className="tch-fine">
            Saved as a draft, visible only to the two of you. Submit it when you’re ready.
          </span>
        </div>

        {state && !state.ok ? (
          <p className="tch-error" role="alert">
            {state.error}
          </p>
        ) : null}
        {state && state.ok && state.warning ? (
          <p className="tch-error" role="alert">
            {state.warning}
          </p>
        ) : null}
        {state && state.ok && !state.warning ? (
          <p className="tch-ok" role="status">
            Draft saved.
          </p>
        ) : null}
      </form>
    </details>
  );
}
