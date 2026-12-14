"use client";

import { useEffect, useSyncExternalStore } from "react";
import { startDemoSurvey } from "@/app/demo/actions";
import { DEMO_SURVEY_OPEN_ID } from "@/lib/demo";
import { completedKey, LEGACY_SURVEY_KEYS, progressKey } from "@/lib/survey-link";

type Status = "not-started" | "in-progress" | "completed";

/** Read on each render. As before, the card does not listen for changes made in other tabs. */
function subscribe() {
  return () => {};
}

/**
 * The Culture Scan card. `surveyId` is the school's open survey (the dashboard
 * picks the newest open one), or null when there is none. Status comes from this
 * device's localStorage for that survey, so finishing one wave doesn't mark the
 * next as done (requirement S6).
 *
 * There is no link to the survey (P4, script 027): it takes a one-time code,
 * which reaches a teacher in a personal link the school lead emails. The demo's
 * open survey (only the demo school has it) also offers a sample link, minted per
 * visitor by the same server action as the landing page's card.
 */
export default function CultureScanCard({ surveyId }: { surveyId: string | null }) {
  // localStorage exists only in the browser. The server render, and the first
  // render while hydrating, use the server snapshot (null, shown as "…"), so the
  // HTML matches; React then re-renders with the real status.
  const status = useSyncExternalStore<Status | null>(
    subscribe,
    () => {
      if (!surveyId) return null;
      if (localStorage.getItem(completedKey(surveyId))) return "completed";
      if (localStorage.getItem(progressKey(surveyId))) return "in-progress";
      return "not-started";
    },
    () => null
  );

  // The keys used before S6 (v1, and v2 without a survey id) are cleared once.
  useEffect(() => {
    for (const key of LEGACY_SURVEY_KEYS) localStorage.removeItem(key);
  }, []);

  const label =
    status === "completed"
      ? "Completed"
      : status === "in-progress"
      ? "In progress"
      : status === "not-started"
      ? "Not started"
      : "…";

  return (
    <section
      style={{
        marginTop: 24,
        padding: 16,
        border: "1px solid #ccc",
        borderRadius: 4,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <h2 style={{ margin: 0 }}>School Culture Scan</h2>
      {surveyId ? (
        <>
          <p style={{ margin: 0 }}>Status: {label}</p>
          <p style={{ margin: 0 }}>
            Your school lead emails you a link to the Culture Scan. It works once and doesn’t sign
            you in.
          </p>
          {surveyId === DEMO_SURVEY_OPEN_ID ? (
            <form action={startDemoSurvey} style={{ margin: 0 }}>
              <button type="submit" className="btn btn-ghost">
                Open a sample link
              </button>
            </form>
          ) : null}
        </>
      ) : (
        <p style={{ margin: 0 }}>Your school has no open Culture Scan right now.</p>
      )}
    </section>
  );
}
