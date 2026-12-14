"use client";

import { useActionState } from "react";
import { closeSurvey, type CloseSurveyState } from "./actions";

/** "Close now" for one open survey (requirement S4, task 35), with its one-line warning. */
export default function CloseSurveyForm({ surveyId }: { surveyId: string }) {
  const [state, action, pending] = useActionState<CloseSurveyState, FormData>(closeSurvey, null);

  return (
    <form action={action} className="svl-close">
      <input type="hidden" name="survey" value={surveyId} />
      <button type="submit" className="btn btn-ghost btn-small" disabled={pending}>
        {pending ? "Closing…" : "Close now"}
      </button>
      <span className="svl-hint">
        Closing can’t be undone. It releases the report if enough people answered.
      </span>
      {state && !state.ok ? (
        <p className="tch-error" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
