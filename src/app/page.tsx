import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import DemoTryButtons from "@/components/DemoTryButtons";
import { startDemoSurvey } from "@/app/demo/actions";
import { DEMO_UNAVAILABLE_NOTICE } from "@/lib/demo-return";

/**
 * Landing screen, ported from the app-screens prototype.
 *
 * The prototype repeated the logo inside the navy hero; here the shared
 * SiteHeader sits above it instead, so the mark isn't rendered twice.
 *
 * The demo section leads with the two "Try as" buttons (M1), which sign the
 * visitor in to a demo account with nothing to type. The Faculty map and
 * Dashboard cards they replace only led to a sign-in wall. Of the two cards that
 * remain, the Culture Scan works without an account: it is a form, since the
 * survey takes a one-time code (P4), and startDemoSurvey mints a fresh sample code
 * for each visitor. The Scan report is for a school lead (P8), so a signed-out
 * visitor lands on /login, whose "Try as school lead" button brings them back to it.
 *
 * A failed "Try as" comes back here with ?demo=unavailable and any ?next= it had
 * (M6), and the buttons keep that next for the second press.
 */

/** Messages the demo actions can send a visitor back here with, as ?demo=<key>. */
const DEMO_NOTICES: Record<string, string> = {
  unavailable: DEMO_UNAVAILABLE_NOTICE,
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string | string[]; next?: string | string[] }>;
}) {
  const { demo, next } = await searchParams;
  const notice = typeof demo === "string" ? DEMO_NOTICES[demo] : undefined;

  return (
    <>
      <SiteHeader />

      <div className="land-hero">
        <div className="wrap">
          <h1>The school culture platform for teachers and the people who lead them.</h1>
          <p>
            Co-mentoring, classroom visits, and a real measure of how your faculty is actually
            connected.
          </p>
          <div className="land-cta">
            <Link className="btn" href="/login">
              Sign in
            </Link>
            <a
              className="btn btn-ghost"
              href="https://github.com/liueric-dev/mentorful"
              style={{ textDecoration: "none", padding: "11.5px 24px" }}
            >
              View on GitHub
            </a>
          </div>
        </div>
      </div>

      <main className="wrap land-demo">
        <p className="mono" style={{ color: "var(--muted)", marginBottom: 4 }}>
          Demo
        </p>
        <h2 style={{ fontSize: 21, marginBottom: 6 }}>Look around without an account</h2>
        <p style={{ fontSize: 15.5, color: "#6B6459", maxWidth: 560 }}>
          Step into a simulated school as its lead or one of its teachers. Everything runs on
          synthetic data. No real school responses.
        </p>
        {notice ? (
          <p className="tch-notice" role="status">
            {notice}
          </p>
        ) : null}
        <DemoTryButtons from="landing" next={typeof next === "string" ? next : null} />
        <div className="demo-row">
          <form action={startDemoSurvey} className="demo-form">
            <button type="submit" className="demo">
              <b>Culture Scan</b>
              <span>Take the survey a teacher takes.</span>
            </button>
          </form>
          <Link className="demo" href="/report">
            <b>Scan report</b>
            <span>The six slides a school gets back.</span>
          </Link>
        </div>
      </main>
    </>
  );
}
