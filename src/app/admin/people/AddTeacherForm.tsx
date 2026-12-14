"use client";

import { useState, useTransition, type FormEvent } from "react";
import { addToRoster, type AddToRosterState } from "./actions";
import { DEFAULT_ROSTER_ROLE, ROSTER_ROLES, signInMessage } from "@/lib/roster";

/**
 * The add-a-teacher form (requirement A4). Submitted with onSubmit rather than
 * `action={...}`, as CycleForm is: React resets a form after an action, which
 * would wipe what the lead typed whenever the database refuses it. The form is
 * cleared only once the person is added.
 *
 * No email is sent. On success the form shows the sign-in address to pass on,
 * with a copy button.
 */
export default function AddTeacherForm() {
  const [state, setState] = useState<AddToRosterState>(null);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setCopied(false);
    startTransition(async () => {
      const result = await addToRoster(null, data);
      setState(result);
      if (result?.ok) {
        setMessage(signInMessage(window.location.origin, result.email));
        form.reset();
      }
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <form onSubmit={submit} className="tch-form ppl-form">
      <label>
        <span className="mono">Email</span>
        <input name="email" type="email" className="field" required autoComplete="off" />
      </label>

      <div className="tch-row">
        <label>
          <span className="mono">First name</span>
          <input name="first_name" className="field" required autoComplete="off" />
        </label>
        <label>
          <span className="mono">Last name</span>
          <input name="last_name" className="field" required autoComplete="off" />
        </label>
      </div>

      <div className="tch-row">
        <label>
          <span className="mono">Department (optional)</span>
          <input name="department" className="field" autoComplete="off" />
        </label>
        <label>
          <span className="mono">Role</span>
          <select name="role" className="field" defaultValue={DEFAULT_ROSTER_ROLE}>
            {ROSTER_ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="tch-form-foot">
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add to the roster"}
        </button>
      </div>

      {state && !state.ok ? (
        <p className="tch-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state && state.ok ? (
        <div className="ppl-share" role="status">
          <p>
            {state.email} is on the roster. No email was sent. {message}
          </p>
          <button type="button" className="btn btn-ghost btn-small" onClick={copy}>
            {copied ? "Copied" : "Copy message"}
          </button>
        </div>
      ) : null}
    </form>
  );
}
