"use client";

import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import SiteHeader from "@/components/SiteHeader";
import { completedKey, LEGACY_SURVEY_KEYS, progressKey } from "@/lib/survey-link";

const SCALE = [
  { value: 1, label: "Strongly disagree" },
  { value: 2, label: "Disagree" },
  { value: 3, label: "Slightly disagree" },
  { value: 4, label: "Slightly agree" },
  { value: 5, label: "Agree" },
  { value: 6, label: "Strongly agree" },
] as const;

type Item = {
  id: string;
  position: number;
  dimension: string;
  reverse: boolean;
  text: string;
};

type Progress = {
  respondent: string;
  currentSection: number;
  answers: Record<string, number>;
  /** Presentation only: whether the intro screen has been dismissed. Persisted
   *  so leaving and coming back mid-scan doesn't replay the intro. */
  started?: boolean;
};

/**
 * The six labels break onto two lines in the prototype ("Strongly" / "disagree")
 * so the boxes stay a uniform height. Every label is one or two words, so
 * splitting on the space reproduces it exactly — and the accessible name is
 * still the full "Strongly disagree", since a <br> is whitespace to a screen
 * reader.
 */
function twoLine(label: string) {
  return label.split(" ").map((word, i) => (
    <Fragment key={word}>
      {i > 0 && <br />}
      {word}
    </Fragment>
  ));
}

/**
 * Progress saved on this device for this survey, or a fresh start with a new
 * respondent token. Browser only: localStorage does not exist on the server.
 */
function readSavedProgress(surveyId: string): Progress {
  const raw = localStorage.getItem(progressKey(surveyId));
  if (raw) {
    try {
      const p = JSON.parse(raw) as Progress;
      return {
        respondent: p.respondent,
        currentSection: p.currentSection ?? 0,
        answers: p.answers ?? {},
        started: p.started ?? false,
      };
    } catch {
      // Unreadable: start over, as below.
    }
  }
  return { respondent: crypto.randomUUID(), currentSection: 0, answers: {}, started: false };
}

/** For useSyncExternalStore: whether we are past hydration never changes again. */
function subscribeNever() {
  return () => {};
}

/**
 * The Culture Scan for one survey (requirement S6). The page around it
 * (./page.tsx) has already checked that the survey in the link is open, and
 * passes its id. Answers go to that survey; the database files them under the
 * survey's school (script 026) and scores them (025), so neither is sent.
 */
export default function SurveyTaker({ surveyId }: { surveyId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // False on the server and while hydrating, true after. The server has no
  // localStorage, so until then the page shows "Loading…" (as the server's HTML
  // does) and the saved progress below is not used or overwritten.
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
  // Saved progress, read once when the page first renders in the browser.
  const [saved] = useState<Progress | null>(() =>
    typeof window === "undefined" ? null : readSavedProgress(surveyId)
  );
  const [respondent] = useState<string>(saved?.respondent ?? "");
  const [currentSection, setCurrentSection] = useState(saved?.currentSection ?? 0);
  const [answers, setAnswers] = useState<Record<string, number>>(saved?.answers ?? {});
  const [started, setStarted] = useState(saved?.started ?? false);

  useEffect(() => {
    const supabase = createClient();
    let settled = false;

    // Never spin forever: if the read hasn't resolved in time, surface an error
    // rather than an infinite "Loading…".
    const timeout = setTimeout(() => {
      if (!settled) {
        setLoadError(
          "The survey is taking too long to load. Check your connection and refresh the page."
        );
      }
    }, 15000);

    supabase
      .from("survey_items")
      .select("id, position, dimension, reverse, text")
      .eq("active", true)
      .order("position")
      .then(({ data, error }) => {
        settled = true;
        clearTimeout(timeout);
        if (error) {
          setLoadError(error.message);
          return;
        }
        // An RLS denial returns an empty array with no error, so [] is a real
        // outcome the render must handle — not a perpetual loading state.
        setItems((data ?? []) as Item[]);
      });

    return () => clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!hydrated || !respondent) return;
    const p: Progress = { respondent, currentSection, answers, started };
    localStorage.setItem(progressKey(surveyId), JSON.stringify(p));
  }, [hydrated, surveyId, respondent, currentSection, answers, started]);

  // The keys used before S6 (v1, and v2 without a survey id) are cleared once.
  useEffect(() => {
    for (const key of LEGACY_SURVEY_KEYS) localStorage.removeItem(key);
  }, []);

  const sections = useMemo(() => {
    if (!items) return [] as string[];
    const seen: string[] = [];
    for (const item of items) {
      if (!seen.includes(item.dimension)) seen.push(item.dimension);
    }
    return seen;
  }, [items]);

  if (loadError) {
    return (
      <>
        <SiteHeader />
        <main style={{ maxWidth: 600, margin: "80px auto", padding: 24 }}>
          <p style={{ color: "red" }}>Could not load survey: {loadError}</p>
          <p style={{ marginTop: 8 }}>
            Please refresh the page. If it keeps happening, contact the person who shared this link.
          </p>
        </main>
      </>
    );
  }

  // Still fetching (items null) or hydrating localStorage — a genuine loading state.
  if (items === null || !hydrated) {
    return (
      <>
        <SiteHeader />
        <main style={{ maxWidth: 600, margin: "80px auto", padding: 24 }}>
          <p>Loading…</p>
        </main>
      </>
    );
  }

  // Fetch resolved but returned nothing usable (empty table, or an RLS denial
  // which returns [] with no error). Show a clear message — never keep spinning.
  if (items.length === 0 || sections.length === 0) {
    return (
      <>
        <SiteHeader />
        <main style={{ maxWidth: 600, margin: "80px auto", padding: 24 }}>
          <h1 style={{ fontSize: 20 }}>Survey unavailable</h1>
          <p style={{ marginTop: 8 }}>
            No survey questions were returned, so the scan can’t be shown right now. The survey may
            not be published yet, or the questions couldn’t be read.
          </p>
          <p style={{ marginTop: 8 }}>
            Please refresh, and if it keeps happening, contact the person who shared this link.
          </p>
        </main>
      </>
    );
  }

  const totalSections = sections.length;

  if (!started) {
    return (
      <>
        <SiteHeader
          sticky
          right={
            <span className="mono" style={{ color: "var(--muted)" }}>
              School Culture Scan
            </span>
          }
        />
        <main className="sv-body sv-intro">
          <h1>Before you start</h1>
          <p>
            Twenty-six questions, about six minutes. There are no right answers, and none of this is
            about your teaching.
          </p>
          <p>
            We’re asking about the school around you: who you can go to when something goes wrong,
            whether it’s safe to say a lesson didn’t work, and whether the adults here are pulling in
            the same direction.
          </p>
          <div className="privacy">
            <b>Your answers are anonymous, structurally.</b>
            <p>
              Not “we promise not to look.” When you submit, your responses are stored against a
              random code that is never connected to your login. There is no way to trace an answer
              back to you, including for us. Your principal sees the whole faculty’s pattern and
              nothing else.
            </p>
          </div>
          <p>
            Answer for the school as it is right now, not as you hope it will be. The scan runs again
            later in the year, and the comparison is the part that matters.
          </p>
          <button
            type="button"
            className="btn"
            style={{ marginTop: 16 }}
            onClick={() => setStarted(true)}
          >
            Start
          </button>
          <p className="sv-fine">
            You can leave and come back. Your answers stay on this device until you submit.
          </p>
        </main>
      </>
    );
  }

  const currentDimension = sections[currentSection];
  const currentItems = items.filter((i) => i.dimension === currentDimension);
  const allAnsweredOnScreen = currentItems.every((i) => answers[i.id] != null);
  const isLast = currentSection === totalSections - 1;

  const remaining = currentItems.filter((i) => answers[i.id] == null).length;
  const remainingLabel =
    remaining === 0
      ? "All answered"
      : `${remaining} question${remaining > 1 ? "s" : ""} left in this section`;

  async function handleSubmit() {
    if (!items) return;
    setSubmitting(true);
    setSubmitError(null);

    // survey_id comes from the link. school_id and scored_value are left out: the
    // database sets the school from the survey (script 026, requirement S6) and the
    // score from the question's direction (script 025, requirement S7), ignoring
    // any value sent.
    const rows = items.map((item) => ({
      survey_id: surveyId,
      respondent,
      item_id: item.id,
      raw_value: answers[item.id],
    }));

    const supabase = createClient();
    const { error } = await supabase.from("survey_responses").insert(rows);
    if (error) {
      // 42501: the insert rules refused it, which for a valid submission means the
      // survey closed while it was being answered.
      setSubmitError(
        error.code === "42501"
          ? "This survey isn’t taking answers any more, so yours weren’t saved."
          : error.message
      );
      setSubmitting(false);
      return;
    }

    localStorage.removeItem(progressKey(surveyId));
    localStorage.setItem(completedKey(surveyId), new Date().toISOString());
    router.push("/survey/complete");
  }

  return (
    <>
      <SiteHeader
        sticky
        right={
          <div className="prog">
            {/* The dimension name is deliberately never shown while answering —
                seeing the name of a thing changes how people rate it. Only the
                section number appears here. */}
            <div className="lbl">
              Section {currentSection + 1} of {totalSections}
            </div>
            <div className="bar">
              <i style={{ width: `${((currentSection + 1) / totalSections) * 100}%` }} />
            </div>
          </div>
        }
      />
      <main className="sv-body">
        {currentItems.map((item) => (
          <fieldset key={item.id} className="item">
            <legend className="q">{item.text}</legend>
            <div className="scale">
              {SCALE.map((s) => {
                const id = `${item.id}-${s.value}`;
                return (
                  <div key={s.value} className="scale-opt">
                    <input
                      type="radio"
                      id={id}
                      name={item.id}
                      value={s.value}
                      checked={answers[item.id] === s.value}
                      onChange={() => setAnswers((prev) => ({ ...prev, [item.id]: s.value }))}
                    />
                    <label htmlFor={id}>{twoLine(s.label)}</label>
                  </div>
                );
              })}
            </div>
          </fieldset>
        ))}

        <div className="sv-nav">
          <span className="left" aria-live="polite">
            {remainingLabel}
          </span>
          <div className="actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() =>
                currentSection === 0 ? setStarted(false) : setCurrentSection((s) => s - 1)
              }
            >
              Back
            </button>
            {isLast ? (
              <button
                type="button"
                className="btn"
                disabled={!allAnsweredOnScreen || submitting}
                onClick={handleSubmit}
              >
                {submitting ? "Submitting…" : "Submit"}
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                disabled={!allAnsweredOnScreen}
                onClick={() => setCurrentSection((s) => s + 1)}
              >
                Next section
              </button>
            )}
          </div>
        </div>

        {submitError && <p className="sv-error">{submitError}</p>}
      </main>
    </>
  );
}
