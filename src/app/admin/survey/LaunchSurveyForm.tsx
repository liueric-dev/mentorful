"use client";

import { useActionState } from "react";
import { launchSurvey, type LaunchSurveyState } from "./actions";

/**
 * "Start the next Culture Scan" (requirement S4, task 35): an optional close date, then the button. The template
 * is the instrument: the same 26 questions, so waves can be compared. The database takes the next wave.
 */
export default function LaunchSurveyForm({ nextWave, minDate }: { nextWave: number; minDate: string }) {
  const [state, action, pending] = useActionState<LaunchSurveyState, FormData>(launchSurvey, null);

  return (
    <form action={action} className="tch-form svl-launch">
      <label>
        <span className="mono">Close date (optional)</span>
        <input type="date" name="closes_on" className="field" min={minDate} />
      </label>
      <button type="submit" className="btn" disabled={pending}>
        {pending ? "Starting…" : "Start the next Culture Scan"}
      </button>
      <p className="svl-hint">
        Starts wave {nextWave}. It closes at the end of the close date (UTC), or when you close it here.
      </p>
      {state && !state.ok ? (
        <p className="tch-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state && state.ok ? (
        <p className="adm-lede" role="status">
          {state.wave !== null ? `Wave ${state.wave} started.` : "Started."} Send its links below.
        </p>
      ) : null}
    </form>
  );
}
