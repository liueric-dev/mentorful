import type { ReactNode } from "react";
import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import { createClient } from "@/lib/supabase/server";
import { isSurveyId } from "@/lib/survey-link";
import SurveyTaker from "./SurveyTaker";

export const dynamic = "force-dynamic";

export const metadata = { title: "Culture Scan" };

/**
 * The Culture Scan, reached by a school's link (requirement S6). The survey is
 * the one in the link; before the questions, survey_is_open() says whether it
 * is taking answers (anon may call it, script 018; open means it exists and is
 * not closed, script 023). That function can't tell a closed survey from a
 * missing one, so both get one message; an id that isn't a uuid is "not found".
 *
 * The one-time code (P4, script 027) is after '#' in the link, which browsers
 * never send to the server, so only SurveyTaker reads it; the database checks it
 * when the answers are submitted.
 */
export default async function SurveyLinkPage({ params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;

  if (!isSurveyId(surveyId)) {
    return (
      <Message title="Survey not found">
        This link doesn’t point to a survey. Check that you copied the whole link your school sent you.
      </Message>
    );
  }

  const supabase = await createClient();
  const { data: open, error } = await supabase.rpc("survey_is_open", { sid: surveyId });

  if (error) {
    return (
      <Message title="Survey unavailable">
        We couldn’t check this survey just now. Please refresh the page, and if it keeps happening,
        contact the person who shared this link.
      </Message>
    );
  }

  if (open !== true) {
    return (
      <Message title="This survey is closed">
        This survey isn’t taking answers, or the link isn’t quite right. If you expected it to be open,
        ask the person who shared the link.
      </Message>
    );
  }

  return <SurveyTaker surveyId={surveyId} />;
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main style={{ maxWidth: 600, margin: "80px auto", padding: 24 }}>
        <h1 style={{ fontSize: 20 }}>{title}</h1>
        <p style={{ marginTop: 8 }}>{children}</p>
        <p style={{ marginTop: 16 }}>
          <Link href="/">Back to the home page</Link>
        </p>
      </main>
    </>
  );
}
