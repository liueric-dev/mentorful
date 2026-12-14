"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { updateDraft, type ActionResult } from "./actions";
import LogFields, { type LogText } from "./LogFields";
import type { ActivityTimes } from "@/lib/activity-time";
import SubmitLogButton from "./SubmitLogButton";

/**
 * The reader's own draft in the journal (V4, V13, V14): read-only fields with
 * "Edit" and "Submit this entry", or, while editing, the same fields as "Log a
 * conversation", prefilled. Only the author is ever given this component; the
 * server checks it again (updateDraft, submitLog) and 017 enforces it.
 *
 * Saved with onSubmit rather than `action={...}`, so a refusal keeps what was
 * typed (V10). A successful save closes the form; the page re-renders with the
 * saved values.
 */
export default function EditableDraft({
  logId,
  domain: initialDomain,
  strategicTag,
  text,
  strengthTags: initialTags,
  times,
  children,
}: {
  logId: string;
  /** The draft's domain, else its pairing's, else "" (a required placeholder). */
  domain: string;
  strategicTag: string;
  text: LogText;
  strengthTags: string[];
  /** The draft's saved times (H1), if any. */
  times: ActivityTimes | null;
  /** The read-only view of the draft. */
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [domain, setDomain] = useState(initialDomain);
  const [strengthTags, setStrengthTags] = useState(initialTags);
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function open() {
    setDomain(initialDomain);
    setStrengthTags(initialTags);
    setState(null);
    setEditing(true);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await updateDraft(data);
      setState(result);
      if (result.ok) setEditing(false);
    });
  }

  if (!editing) {
    return (
      <>
        {children}
        <div className="tch-draft-actions">
          <button className="btn btn-ghost" type="button" onClick={open}>
            Edit
          </button>
          <SubmitLogButton logId={logId} />
        </div>
        {state && state.ok ? (
          <p className="tch-ok" role="status">
            Changes saved.
          </p>
        ) : null}
      </>
    );
  }

  return (
    <form onSubmit={submit} className="tch-form tch-edit">
      <input type="hidden" name="log_id" value={logId} />
      <LogFields
        domain={domain}
        onDomainChange={setDomain}
        defaultTag={strategicTag}
        text={text}
        strengthTags={strengthTags}
        onStrengthTagsChange={setStrengthTags}
        times={times}
      />

      <div className="tch-form-foot">
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </button>
        <button className="btn btn-ghost" type="button" disabled={pending} onClick={() => setEditing(false)}>
          Cancel
        </button>
      </div>

      {state && !state.ok ? (
        <p className="tch-error" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
