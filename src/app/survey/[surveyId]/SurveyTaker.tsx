"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import SiteHeader from "@/components/SiteHeader";
import { completedKey, LEGACY_SURVEY_KEYS, progressKey } from "@/lib/survey-link";
import {
  buildAnswers,
  isSurveyCode,
  NO_CODE_MESSAGE,
  readHashParam,
  submitErrorMessage,
  submitOutcome,
} from "@/lib/survey-code";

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
  text: string;
};

type Progress = {
  /** The one-time survey code (P4, script 027), so a reload resumes. Gone once it is used. */
  code: string | null;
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
 * The code from the link (after '#', P4) and the progress saved on this device
 * for this survey. A code in the link wins; saved answers are kept only if they
 * were made with that same code, so a second person opening their own link on a
 * shared device starts fresh. Browser only: localStorage and the hash do not
 * exist on the server.
 */
function readSavedProgress(surveyId: string): Progress {
  const fromLink = readHashParam(window.location.hash, "code");
  const linkCode = isSurveyCode(fromLink) ? fromLink : null;
  const fresh: Progress = { code: linkCode, currentSection: 0, answers: {}, started: false };

  const raw = localStorage.getItem(progressKey(surveyId));
  if (!raw) return fresh;
  try {
    const p = JSON.parse(raw) as Partial<Progress>;
    const savedCode = isSurveyCode(p.code) ? p.code : null;
    if (linkCode && savedCode !== linkCode) return fresh;
    return {
      code: linkCode ?? savedCode,
      currentSection: p.currentSection ?? 0,
      answers: p.answers ?? {},
      started: p.started ?? false,
    };
  } catch {
    return fresh;
  }
}

/**
 * The Culture Scan for one survey (requirement S6). The page around it
 * (./page.tsx) has already checked that the survey in the link is open, and
 * passes its id. The one-time code (P4) comes after '#' in the link, put there
 * by /survey/start (a teacher's emailed link) or the demo's sample link; without
 * one there are no questions. Answers go in through submit_survey() (script
 * 027) with that code, which makes the anonymous respondent id itself; the
 * database files them under the survey's school (026) and scores them (025).
 */
export default function SurveyTaker({ surveyId }: { surveyId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // The code and saved progress, read once in the browser (false until then: the
  // server has neither the hash nor localStorage, so the page shows "Loading…" and
  // nothing is saved over the progress).
  const [loaded, setLoaded] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [currentSection, setCurrentSection] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [started, setStarted] = useState(false);

  // Read in an effect, not while rendering: arriving by a client-side navigation
  // (the demo's sample link is a server action's redirect), the page renders
  // before the router has put the new URL, and its '#code=', in place.
  useEffect(() => {
    const p = readSavedProgress(surveyId);
    /* eslint-disable react-hooks/set-state-in-effect -- the hash and localStorage exist only in the browser */
    setCode(p.code);
    setCurrentSection(p.currentSection);
    setAnswers(p.answers);
    setStarted(p.started ?? false);
    setLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [surveyId]);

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
      .select("id, position, dimension, text")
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
    if (!loaded || !code) return;
    const p: Progress = { code, currentSection, answers, started };
    localStorage.setItem(progressKey(surveyId), JSON.stringify(p));
  }, [loaded, surveyId, code, currentSection, answers, started]);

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

  // No code, from the link or this device's progress: nothing to answer with.
  if (loaded && !code) {
    return (
      <>
        <SiteHeader />
        <main style={{ maxWidth: 600, margin: "80px auto", padding: 24 }}>
          <h1 style={{ fontSize: 20 }}>School Culture Scan</h1>
          <p style={{ marginTop: 8 }}>{NO_CODE_MESSAGE}</p>
          <p style={{ marginTop: 8 }}>
            Each link works once and doesn’t sign you in, so nobody can connect your answers to you.
          </p>
        </main>
      </>
    );
  }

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

  // Still fetching (items null) or reading this device's progress — a genuine loading state.
  if (items === null || !loaded) {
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
    if (!items || !code) return;
    const payload = buildAnswers(items, answers);
    if (!payload) {
      setSubmitError("Answer every question before submitting.");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);

    // One call: the survey from the link, the code, and { question id: answer }.
    // The database checks the code and the answers, records the code as used,
    // makes the respondent id, and sets the school (026) and the scores (025).
    const supabase = createClient();
    const { error } = await supabase.rpc("submit_survey", {
      p_survey: surveyId,
      p_code: code,
      p_answers: payload,
    });
    if (error) {
      // A used code is spent: forget it here, so the page doesn't offer it again.
      if (submitOutcome(error) === "used") localStorage.removeItem(progressKey(surveyId));
      setSubmitError(submitErrorMessage(error));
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
