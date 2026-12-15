"use client";

import { useState, useTransition, type FormEvent } from "react";
import { requestPairing } from "./pairing-actions";
import { CONCERN_DOMAINS, DOMAIN_LABEL } from "@/lib/domains";

type Colleague = { id: string; name: string; department: string | null };

/**
 * "+ Suggest a colleague" under the next-cycle line (C14, task 50): colleague, who visits, domain, and the tag only
 * when the cycle has no priority (otherwise the priority is the tag). The server picks the cycle; the form closes
 * once the suggestion is sent and keeps the choices on a refusal (onSubmit, so React doesn't reset the form).
 */
export default function SuggestForm({ colleagues, askTag }: { colleagues: Colleague[]; askTag: boolean }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setError(null);
    start(async () => {
      const r = await requestPairing(data);
      if (r && r.ok) setOpen(false);
      else setError(r && !r.ok ? r.error : "Couldn’t send the suggestion.");
    });
  }

  if (!open) {
    return (
      <button type="button" className="nc-open" onClick={() => setOpen(true)} disabled={colleagues.length === 0}>
        + Suggest a colleague
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="nc-form">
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
      <label>
        <span className="mono">Who visits</span>
        <select name="direction" className="field" required defaultValue="visit">
          <option value="visit">I visit their classroom</option>
          <option value="host">They visit mine</option>
        </select>
      </label>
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
      {askTag ? (
        <label>
          <span className="mono">Strategic tag</span>
          <input name="strategic_tag" className="field" required maxLength={80} />
        </label>
      ) : null}
      <div className="nc-actions">
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send to your school lead"}
        </button>
        <button className="nc-open" type="button" disabled={pending} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error ? (
        <p className="tch-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
