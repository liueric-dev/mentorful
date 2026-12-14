"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";

const PROGRESS_KEY = "mentorful:culture-scan-v2:progress";
const COMPLETED_KEY = "mentorful:culture-scan-v2:completed";

type Status = "not-started" | "in-progress" | "completed";

function readStatus(): Status {
  if (localStorage.getItem(COMPLETED_KEY)) return "completed";
  if (localStorage.getItem(PROGRESS_KEY)) return "in-progress";
  return "not-started";
}

/** Read on each render. As before, the card does not listen for changes made in other tabs. */
function subscribe() {
  return () => {};
}

export default function CultureScanCard() {
  // localStorage exists only in the browser. The server render, and the first
  // render while hydrating, use the server snapshot (null, shown as "…"), so the
  // HTML matches; React then re-renders with the real status.
  const status = useSyncExternalStore<Status | null>(subscribe, readStatus, () => null);

  useEffect(() => {
    localStorage.removeItem("mentorful:culture-scan:progress");
    localStorage.removeItem("mentorful:culture-scan:completed");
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
      <p style={{ margin: 0 }}>Status: {label}</p>
      {cta && <Link href="/survey">{cta}</Link>}
    </section>
  );
}
