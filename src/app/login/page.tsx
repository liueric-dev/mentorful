"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import SiteHeader from "@/components/SiteHeader";
import DemoTryButtons from "@/components/DemoTryButtons";
import { DEMO_UNAVAILABLE_NOTICE } from "@/lib/demo-return";

/**
 * The "Try as" buttons, carrying ?next= so a visitor sent here from a signed-in
 * page goes back to it (O8, M5). startDemo validates it (A6).
 *
 * useSearchParams in a prerendered page needs a Suspense boundary, so only this
 * piece reads it: the rest of /login prerenders as before, and the fallback is
 * the same buttons without a next.
 *
 * A failed "Try as" comes back here with ?demo=unavailable and the same ?next=
 * (M6): the notice shows above the buttons, which keep that next.
 */
function LoginDemoButtons() {
  const params = useSearchParams();
  const next = params.get("next");
  const unavailable = params.get("demo") === "unavailable";
  return (
    <>
      {unavailable ? (
        <p className="tch-notice" role="status">
          {DEMO_UNAVAILABLE_NOTICE}
        </p>
      ) : null}
      <DemoTryButtons from="login" next={next} />
    </>
  );
}

/**
 * Login and check-your-email screens, ported from the app-screens prototype.
 *
 * The prototype repeated the logo inside the left column; here the shared
 * SiteHeader sits above both screens instead, so the mark isn't rendered twice.
 * All other copy is verbatim, except the address on the sent screen, which is
 * the one the person actually typed rather than the prototype's placeholder.
 */
export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">(
    "idle"
  );
  const [error, setError] = useState<string | null>(null);
  // Separate from `status` so a failed resend doesn't drop the person back to
  // the form — they still have a valid link from the first send.
  const [resend, setResend] = useState<"idle" | "sending" | "sent" | "error">("idle");

  // The emailed link returns to ?next= too. Read at click time, so the page
  // needs no Suspense boundary for it; /auth/callback validates it (A6).
  function callbackUrl() {
    const url = new URL("/auth/callback", window.location.origin);
    const next = new URLSearchParams(window.location.search).get("next");
    if (next) url.searchParams.set("next", next);
    return url.toString();
  }

  async function sendLink(address: string) {
    const supabase = createClient();
    return supabase.auth.signInWithOtp({
      email: address,
      options: {
        emailRedirectTo: callbackUrl(),
      },
    });
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("sending");
    setError(null);

    const { error } = await sendLink(email);

    if (error) {
      setStatus("error");
      setError(error.message);
      return;
    }

    setResend("idle");
    setStatus("sent");
  }

  async function handleResend() {
    setResend("sending");
    const { error } = await sendLink(email);
    setResend(error ? "error" : "sent");
  }

  function handleStartOver() {
    // Keep the address in the field — "wrong address?" means correct it, not
    // retype it from scratch.
    setStatus("idle");
    setResend("idle");
    setError(null);
  }

  if (status === "sent") {
    return (
      <>
        <SiteHeader />
        <div className="auth">
          <div className="auth-left">
            <div className="auth-box">
              <div className="sent-icon" aria-hidden>
                ✉
              </div>
              <h1>Check your email</h1>
              <p className="sub">
                A sign-in link is on its way to <strong>{email}</strong>. It works once and
                expires in an hour.
              </p>
              <p style={{ fontSize: 15, color: "#6B6459" }}>
                Nothing after a minute? School spam filters are the usual culprit. Look for a
                message from Mentorful, or send another link.
              </p>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ marginTop: 10 }}
                onClick={handleResend}
                disabled={resend === "sending"}
              >
                {resend === "sending" ? "Sending…" : "Send another link"}
              </button>
              {resend === "sent" && (
                <p className="auth-status">Another link is on its way.</p>
              )}
              {resend === "error" && (
                <p className="auth-error">
                  {"That didn't send. Wait a moment and try again — your first link should still work."}
                </p>
              )}
              <p className="help">
                Wrong address?{" "}
                <a
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    handleStartOver();
                  }}
                >
                  Start over
                </a>
              </p>
            </div>
          </div>
          <div className="auth-right">
            <h2>{"Still can't get in?"}</h2>
            <p>
              Some school districts block outside links entirely. If nothing arrives after two
              attempts, please know that all of our email operators are currently assisting other
              teachers. Your call is important to us. Please try again later.
            </p>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <SiteHeader />
      <div className="auth">
        <div className="auth-left">
          <div className="auth-box">
            <h1>Sign in with your school email</h1>
            <p className="sub">{"No password. We'll email you a link that signs you in."}</p>
            <form onSubmit={handleSubmit}>
              <label className="mono auth-label" htmlFor="email">
                School email
              </label>
              <input
                id="email"
                className="field"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@yourschool.org"
                autoComplete="email"
              />
              <button
                type="submit"
                className="btn"
                style={{ width: "100%", marginTop: 14 }}
                disabled={status === "sending"}
              >
                {status === "sending" ? "Sending…" : "Send my link"}
              </button>
              {error && <p className="auth-error">{error}</p>}
            </form>
            <div className="auth-demo">
              <p>Just looking? Step into a demo school with simulated data. No email needed.</p>
              <Suspense fallback={<DemoTryButtons from="login" />}>
                <LoginDemoButtons />
              </Suspense>
            </div>
            <p className="help">
              {"Your school set up your account, so there's nothing to create. Can't get in? "}
              {"All of our email operators are unavailable right now. Please try again later."}
            </p>
          </div>
        </div>
        <div className="auth-right">
          <h2>{"You're here because your school is running a Culture Scan."}</h2>
          <p>{"It takes about six minutes, once. Here's the whole thing:"}</p>
          <div className="steps-mini">
            <div>
              <i>01</i>
              <span>Answer 26 questions about the school around you.</span>
            </div>
            <div>
              <i>02</i>
              <span>Your answers are unlinked from you the moment you submit.</span>
            </div>
            <div>
              <i>03</i>
              <span>Your school gets the combined picture. Nobody gets yours.</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
