import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import { startDemo } from "@/app/demo/actions";

/**
 * Landing screen, ported from the app-screens prototype.
 *
 * The prototype repeated the logo inside the navy hero; here the shared
 * SiteHeader sits above it instead, so the mark isn't rendered twice.
 *
 * The demo section leads with the two "Try as" buttons (M1), which sign the
 * visitor in to a demo account with nothing to type. The Faculty map and
 * Dashboard cards they replace only led to a sign-in wall. The two cards that
 * remain work without an account.
 */

const DEMOS = [
  { href: "/survey", title: "Culture Scan", blurb: "Take the survey a teacher takes." },
  { href: "/report", title: "Scan report", blurb: "The six slides a school gets back." },
];

/** Messages the demo actions can send a visitor back here with, as ?demo=<key>. */
const DEMO_NOTICES: Record<string, string> = {
  unavailable: "The demo couldn't start just now. Try again in a minute.",
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string | string[] }>;
}) {
  const { demo } = await searchParams;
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
        <div className="demo-try">
          <form action={startDemo}>
            <input type="hidden" name="role" value="lead" />
            <button type="submit" className="btn">
              Try as school lead
            </button>
          </form>
          <form action={startDemo}>
            <input type="hidden" name="role" value="teacher" />
            <button type="submit" className="btn btn-ghost">
              Try as teacher
            </button>
          </form>
        </div>
        <div className="demo-row">
          {DEMOS.map((d) => (
            <Link key={d.href} className="demo" href={d.href}>
              <b>{d.title}</b>
              <span>{d.blurb}</span>
            </Link>
          ))}
        </div>
      </main>
    </>
  );
}
