import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadReportWithComparison } from "@/lib/report/data";
import { surveyLabel } from "@/lib/report/load";
import { buildFindings, efficacyHeadline } from "@/lib/report/findings";
import { compareWaves } from "@/lib/report/compare";
import { DeckToolbar, SlideActions } from "./DeckExport";
import IntroSlide from "./slides/IntroSlide";
import BarsSlide from "./slides/BarsSlide";
import NetworkSlide from "./slides/NetworkSlide";
import GapSlide from "./slides/GapSlide";
import StartHereSlide from "./slides/StartHereSlide";
import ActionsSlide from "./slides/ActionsSlide";
import ComparisonSlide from "./slides/ComparisonSlide";
import SiteHeader from "@/components/SiteHeader";

/**
 * Culture Scan report — previews the 16:9 deck slides stacked: six, or seven
 * when an earlier wave of the school's is released too (the comparison, slide
 * 3, task 36).
 *
 * Server component. The numbers come from the database as totals
 * (culture_scan_aggregate, scripts 022 and 023), read with the signed-in lead's
 * session; no response row ever reaches this server, let alone the client. The
 * database releases them only after the survey closes and at or above the
 * participation floor; before that the page shows the count and why.
 *
 * Only a signed-in school lead sees it, and only for their own school (P8): a
 * signed-out visitor goes to /login (which, on the demo, offers "Try as school
 * lead"), and anyone else signed in goes back to their dashboard. The database
 * function makes the same check, so this gate is for the reader, not the data.
 */

// Reads the DB on every request; never prerender at build time.
export const dynamic = "force-dynamic";

export const metadata = { title: "Culture Scan report" };

const page: React.CSSProperties = { maxWidth: 1120, margin: "40px auto", padding: 24 };

export default async function ReportPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/report");

  const { data: me } = await supabase
    .from("profiles")
    .select("role, school_id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (me?.role !== "admin") redirect("/dashboard?notice=report-admin-only");

  const { load, previous } = await loadReportWithComparison(me.school_id);

  if (load.status === "misconfigured") {
    return (
      <>
        <SiteHeader />
        <main style={page}>
          <h1>Culture Scan report</h1>
          <p style={{ color: "#d03b3b" }}>{load.message}</p>
        </main>
      </>
    );
  }

  if (load.status === "no-survey") {
    return (
      <>
        <SiteHeader />
        <main style={page}>
          <h1>Culture Scan report</h1>
          <p>Your school has no Culture Scan yet.</p>
        </main>
      </>
    );
  }

  if (load.status === "open") {
    return (
      <>
        <SiteHeader />
        <main style={page}>
          <h1>Culture Scan report</h1>
          <p style={{ color: "#52514e" }}>{surveyLabel(load.survey)}</p>
          <p>
            {load.n} {load.n === 1 ? "response" : "responses"} so far. Results are released after the
            survey closes.
          </p>
        </main>
      </>
    );
  }

  if (load.status === "below-floor") {
    return (
      <>
        <SiteHeader />
        <main style={page}>
          <h1>Culture Scan report</h1>
          <p style={{ color: "#52514e" }}>{surveyLabel(load.survey)}</p>
          <p>
            The survey closed with {load.n} {load.n === 1 ? "response" : "responses"}, below this
            school&rsquo;s floor of {load.floor}. The floor is 30 responses or 60% of the faculty,
            whichever is higher, so that the results describe the school and no one&rsquo;s answers
            can be picked out.
          </p>
        </main>
      </>
    );
  }

  const { stats } = load;
  const findings = buildFindings(stats);
  const headline = efficacyHeadline(stats);
  // S4: the earlier released wave, compared with this one. The demo-data banner applies if either has synthetic
  // answers, on every slide and in the CSV.
  const comparison = previous
    ? compareWaves({ survey: previous.survey, stats: previous.stats }, { survey: load.survey, stats })
    : null;
  const synthetic = load.includesSynthetic || (previous?.includesSynthetic ?? false);
  const label = surveyLabel(load.survey);
  const footerLeft = `${label} · ${stats.n} respondents`;

  type Position = { slideNumber: number; slideCount: number };
  type Slide = { name: string; render: (n: Position) => React.ReactNode };
  const deck: Slide[] = [
    {
      name: "intro",
      render: (n) => <IntroSlide synthetic={synthetic} footerLeft={footerLeft} {...n} />,
    },
    {
      name: "dimension-means",
      render: (n) => (
        <BarsSlide
          stats={stats}
          headline={headline}
          finding={findings.loadBearing.finding.sentence}
          synthetic={synthetic}
          footerLeft={footerLeft}
          {...n}
        />
      ),
    },
    ...(comparison
      ? [
          {
            name: "since-last-wave",
            render: (n: Position) => (
              <ComparisonSlide
                comparison={comparison}
                items={stats.itemTotal}
                synthetic={synthetic}
                footerLeft={
                  `${load.survey.name} · wave ${comparison.earlier.survey.wave} (${comparison.earlier.n} ` +
                  `respondents) → wave ${comparison.later.survey.wave} (${comparison.later.n} respondents)`
                }
                {...n}
              />
            ),
          },
        ]
      : []),
    {
      name: "network",
      render: (n) => (
        <NetworkSlide
          stats={stats}
          finding={findings.network.finding.sentence}
          synthetic={synthetic}
          footerLeft={footerLeft}
          {...n}
        />
      ),
    },
    {
      name: "efficacy-structure-gap",
      render: (n) => (
        <GapSlide
          gap={findings.gap}
          finding={findings.gap.finding.sentence}
          synthetic={synthetic}
          footerLeft={footerLeft}
          {...n}
        />
      ),
    },
    {
      name: "start-here",
      render: (n) => (
        <StartHereSlide
          stats={stats}
          weakest={findings.weakest}
          finding={findings.weakest.finding.sentence}
          synthetic={synthetic}
          footerLeft={footerLeft}
          {...n}
        />
      ),
    },
    {
      name: "actions",
      render: (n) => (
        <ActionsSlide
          weakest={findings.weakest.dimension}
          synthetic={synthetic}
          footerLeft={footerLeft}
          {...n}
        />
      ),
    },
  ];
  // Numbered here, since the comparison is not always in the deck; the export finds slides by these numbers.
  const slides = deck.map((slide, i) => ({
    name: slide.name,
    node: slide.render({ slideNumber: i + 1, slideCount: deck.length }),
  }));

  return (
    <>
      <SiteHeader />
      <main style={page}>
        <h1 style={{ marginBottom: 4 }}>{load.survey.name}</h1>
        <p style={{ margin: "8px 0 6px", fontSize: 20, fontWeight: 600, color: "#0b0b0b" }}>
          {headline.sentence}
        </p>
        <p style={{ marginTop: 0, color: "#52514e" }}>
          {stats.n} respondents · {stats.itemTotal} items
          {load.survey.wave !== null ? ` · wave ${load.survey.wave}` : ""} · {slides.length} slides, 16:9
        </p>

        {synthetic && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              margin: "20px 0",
              padding: "14px 16px",
              background: "#fdf3dc",
              borderLeft: "6px solid #fab219",
              borderRadius: 4,
            }}
          >
            <span aria-hidden style={{ fontSize: 20, lineHeight: 1 }}>
              ⚠
            </span>
            <span style={{ fontSize: 14, color: "#0b0b0b" }}>
              <strong>Synthetic demo data — not real staff responses.</strong> Every number and
              finding below is generated. Clear the synthetic rows before showing this to a school.
            </span>
          </div>
        )}

        <div style={{ margin: "24px 0" }}>
          <DeckToolbar
            count={slides.length}
            csv={{
              stats,
              meta: { survey: load.survey.name, wave: load.survey.wave, includesSynthetic: synthetic },
              comparison,
            }}
          />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 40 }}>
          {slides.map((slide, i) => (
            <section key={slide.name}>
              <div style={{ border: "1px solid rgba(11,11,11,0.10)", borderRadius: 8, overflow: "hidden" }}>
                {slide.node}
              </div>
              <SlideActions index={i + 1} name={slide.name} />
            </section>
          ))}
        </div>
      </main>
    </>
  );
}
