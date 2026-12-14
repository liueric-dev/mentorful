"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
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

  const cta =
    status === "in-progress" ? "Continue" : status === "not-started" ? "Start" : null;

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
          {cta && <Link href={`/survey/${surveyId}`}>{cta}</Link>}
        </>
      ) : (
        <p style={{ margin: 0 }}>Your school has no open Culture Scan right now.</p>
      )}
    </section>
  );
}
