"use client";

import { useState, useTransition, type FormEvent } from "react";
import { createCycle, type CreateCycleState } from "./actions";
import {
  CYCLE_LENGTHS,
  CYCLE_STATUSES,
  DEFAULT_CYCLE_LENGTH,
  DEFAULT_CYCLE_STATUS,
  endDateForLength,
  isCycleLength,
  type CycleLength,
} from "@/lib/cycles";

/**
 * The create-cycle form. Choosing a start date or a length fills in the end
 * date; the end date stays editable. The server checks everything again
 * (validateCycle), and the end date has no native `min`, so a bad range gets
 * the same readable message whichever way it arrives.
 *
 * Submitted with onSubmit rather than `action={...}`: React resets a form after
 * an action, which would wipe what the lead typed whenever the server refuses
 * it. Here the form is cleared only once the cycle is saved.
 */
export default function CycleForm() {
  const [state, setState] = useState<CreateCycleState>(null);
  const [pending, startTransition] = useTransition();
  const [start, setStart] = useState("");
  const [length, setLength] = useState<CycleLength>(DEFAULT_CYCLE_LENGTH);
  const [end, setEnd] = useState("");

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    startTransition(async () => {
      const result = await createCycle(null, data);
      setState(result);
      if (result?.ok) {
        form.reset();
        setStart("");
        setLength(DEFAULT_CYCLE_LENGTH);
        setEnd("");
      }
    });
  }

  return (
    <form onSubmit={submit} className="tch-form cyc-form">
      <label>
        <span className="mono">Name</span>
        <input name="name" className="field" required placeholder="Spring 2026" />
      </label>

      <div className="cyc-dates">
        <label>
          <span className="mono">Start date</span>
          <input
            type="date"
            name="starts_at"
            className="field"
            required
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              setEnd(endDateForLength(e.target.value, length));
            }}
          />
        </label>

        <label>
          <span className="mono">Length</span>
          <select
            name="length"
            className="field"
            value={length}
            onChange={(e) => {
              const next = isCycleLength(e.target.value) ? e.target.value : DEFAULT_CYCLE_LENGTH;
              setLength(next);
              setEnd(endDateForLength(start, next));
            }}
          >
            {(Object.keys(CYCLE_LENGTHS) as CycleLength[]).map((k) => (
              <option key={k} value={k}>
                {CYCLE_LENGTHS[k].label}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span className="mono">End date</span>
          <input
            type="date"
            name="ends_at"
            className="field"
            required
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
      </div>

      <div className="tch-row">
        <label>
          <span className="mono">Strategic priority</span>
          <input name="strategic_priority" className="field" placeholder="What the school is working on together" />
        </label>

        <label>
          <span className="mono">Status</span>
          <select name="status" className="field" defaultValue={DEFAULT_CYCLE_STATUS}>
            {CYCLE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="tch-form-foot">
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create cycle"}
        </button>
      </div>

      {state && !state.ok ? (
        <p className="tch-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state && state.ok ? (
        <p className="tch-ok" role="status">
          {state.name} is set up.
        </p>
      ) : null}
    </form>
  );
}
