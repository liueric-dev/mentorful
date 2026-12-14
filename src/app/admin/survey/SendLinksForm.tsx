"use client";

import { useActionState } from "react";
import { sendSurveyLinks, type SendLinksState } from "./actions";

/**
 * The send button for one open survey (P4, task 21), and what the last press did.
 * A real school: counts, and "press again" when the time budget ran out. The demo
 * school: the names and links, shown here instead of emailed.
 */
export default function SendLinksForm({
  surveyId,
  label,
  disabled,
}: {
  surveyId: string;
  label: string;
  disabled: boolean;
}) {
  const [state, action, pending] = useActionState<SendLinksState, FormData>(sendSurveyLinks, null);

  return (
    <div className="svs-send">
      <form action={action}>
        <input type="hidden" name="survey" value={surveyId} />
        <button type="submit" className="btn" disabled={disabled || pending}>
          {pending ? "Working…" : label}
        </button>
      </form>

      {state && "error" in state && state.error && !("sent" in state) ? (
        <p className="tch-error" role="alert">
          {state.error}
        </p>
      ) : null}

      {state && "sent" in state ? (
        <div role="status">
          {state.demo ? (
            <>
              <p className="adm-lede">
                {state.sent} link{state.sent === 1 ? "" : "s"} made. In the demo these links are shown
                here; a real school emails them. Each works once and doesn’t sign anyone in.
              </p>
              {state.links && state.links.length > 0 ? (
                <ul className="svs-links">
                  {state.links.map((l) => (
                    <li key={l.link}>
                      <span>{l.name}</span>{" "}
                      <a href={l.link} target="_blank" rel="noreferrer" className="mono">
                        {l.link}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <p className="adm-lede">
              Sent {state.sent}.
              {state.failed > 0
                ? ` ${state.failed} couldn’t be sent and still show as not sent; press again to retry.`
                : ""}
              {state.skipped > 0 ? ` ${state.skipped} already had a link.` : ""}
              {state.left > 0 ? ` ${state.left} not reached yet: press again to carry on.` : ""}
            </p>
          )}
          {state.error ? (
            <p className="tch-error" role="alert">
              {state.error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
