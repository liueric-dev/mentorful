"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSurveyId } from "@/lib/survey-link";
import { deliverViaResend, isDemoSchool, originFromHeaders, sendLinks, type SendResult } from "@/lib/survey-send";

export type SendLinksState = SendResult | { error: string } | null;

type RosterRow = { id: string; first_name: string | null; last_name: string | null; email: string | null };

/**
 * The school lead's "Email links" button (requirement P4, task 21).
 *
 * Runs on the lead's SESSION client: script 027's functions check that the caller
 * is a lead of the survey's school, and issuing or withdrawing a link also needs
 * SURVEY_SEND_KEY, which only this server holds (a lead calling the function from
 * the browser has no key, so can't issue teachers' tokens to themselves). The
 * roster comes from school_roster() (033), who already has a link from
 * survey_invitations_sent() (027). sendLinks (src/lib/survey-send.ts) does the
 * rest: a real school gets the emails through Resend (RESEND_API_KEY); the demo
 * school gets fresh links on screen and no email.
 *
 * Never logs a token, a link or an email body.
 */
export async function sendSurveyLinks(_prev: SendLinksState, formData: FormData): Promise<SendLinksState> {
  const surveyId = formData.get("survey");
  if (!isSurveyId(surveyId)) return { error: "That isn’t a survey." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "You need to be signed in." };

  const { data: me } = await supabase
    .from("profiles")
    .select("id, school_id, role")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (me?.role !== "admin" || !me.school_id) return { error: "Only a school lead can send survey links." };

  const demo = isDemoSchool(me.school_id);
  const sendKey = process.env.SURVEY_SEND_KEY;
  const resendKey = process.env.RESEND_API_KEY;
  if (!sendKey) return { error: "Sending survey links isn’t set up on this site yet (SURVEY_SEND_KEY)." };
  if (!demo && !resendKey) return { error: "Sending email isn’t set up on this site yet (RESEND_API_KEY)." };

  // The link's site, from the request (as /auth/callback does).
  const headersList = await headers();
  const site = originFromHeaders((name) => headersList.get(name));
  if (!site) return { error: "Couldn’t tell this site’s address, so no links were made." };

  const [{ data: roster, error: rosterError }, { data: sentRows, error: sentError }] = await Promise.all([
    supabase.rpc("school_roster"),
    supabase.rpc("survey_invitations_sent", { p_survey: surveyId }),
  ]);
  if (rosterError || sentError) {
    console.error("[survey-send] reading the roster failed:", rosterError?.code ?? "", sentError?.code ?? "");
    return { error: "Couldn’t read the roster or who has a link. Nothing was sent." };
  }

  const people = ((roster ?? []) as RosterRow[]).map((m) => ({
    id: m.id,
    name: [m.first_name, m.last_name].filter(Boolean).join(" ") || "—",
    email: m.email,
  }));
  const alreadySent = new Set(((sentRows ?? []) as { profile_id: string }[]).map((r) => r.profile_id));

  const result = await sendLinks({
    people,
    alreadySent,
    demo,
    origin: site,
    issue: async (profileId) => {
      const { data, error } = await supabase.rpc("issue_survey_invitation", {
        p_survey: surveyId,
        p_profile: profileId,
        p_send_key: sendKey,
      });
      return { token: typeof data === "string" ? data : null, error };
    },
    withdraw: async (profileId) => {
      const { error } = await supabase.rpc("withdraw_survey_invitation", {
        p_survey: surveyId,
        p_profile: profileId,
        p_send_key: sendKey,
      });
      return { error };
    },
    deliver: (to, email) => deliverViaResend(fetch, resendKey ?? "", to, email),
  });

  revalidatePath("/admin/survey");
  return result;
}
