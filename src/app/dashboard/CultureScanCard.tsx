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
 * The Culture Scan banner (task 46: a banner in the main column, shown only
 * while the school has an open survey; the page renders it only then).
 * `surveyId` is the school's newest open survey. Status comes from this
 * device's localStorage for that survey, so finishing one wave doesn't mark the
 * next as done (requirement S6).
 *
 * There is no link to the survey (P4, script 027): it takes a one-time code,
 * which reaches a teacher in a personal link the school lead emails. The demo's
 * open survey (only the demo school has it) also offers a sample link, minted per
 * visitor by the same server action as the landing page's card.
 */
export default function CultureScanCard({ surveyId }: { surveyId: string }) {
  // localStorage exists only in the browser. The server render, and the first
  // render while hydrating, use the server snapshot (null, shown as "…"), so the
  // HTML matches; React then re-renders with the real status.
  const status = useSyncExternalStore<Status | null>(
    subscribe,
    () => {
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
    <section className="cs-banner" aria-label="School Culture Scan">
      <div className="cs-banner-text">
        <h2>The School Culture Scan is open</h2>
        <p>
          Your school lead emails you a link to the Culture Scan. It works once and doesn’t sign you in, so your
          answers aren’t tied to you.
        </p>
        <p className="mono cs-banner-status">Status on this device: {label}</p>
      </div>
      {surveyId === DEMO_SURVEY_OPEN_ID ? (
        <form action={startDemoSurvey} className="cs-banner-form">
          <button type="submit" className="cs-banner-btn">
            Open a sample link
          </button>
        </form>
      ) : null}
    </section>
  );
}
