"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEMO_ACCOUNTS, DEMO_SURVEY_OPEN_ID, isDemoRole } from "@/lib/demo";
import { safeNextPath } from "@/lib/safe-next";
import { demoUnavailablePath } from "@/lib/demo-return";
import { isSurveyCode, surveyCodePath } from "@/lib/survey-code";

/**
 * Demo sign-in and sign-out (requirements M1, M3).
 *
 * startDemo mints a one-time sign-in token for a demo account with the service
 * key (generateLink sends no email when called from the admin API) and redeems it
 * on the visitor's session client, which writes the session cookies. The demo
 * accounts have no password, so there is nothing a visitor can change that would
 * stop the next visitor getting in. Switching roles is the same call, since
 * redeeming a token replaces the current session.
 *
 * The role comes from a form field, so it is checked against the two known roles
 * before it is used: the email is looked up from src/lib/demo.ts and never taken
 * from the request.
 *
 * An optional `next` field (from /login, O8 and M5) sends the visitor back to the
 * page they asked for. It is checked with safeNext (A6); anything that would leave
 * the site falls back to the account's landing page. A teacher sent to an admin
 * page is turned away there, as for any teacher.
 *
 * A failure goes back to the page the form was on (its `from` field: the landing
 * page or /login) with the notice and the same `next`, so a second press still
 * lands where the visitor was going (M6, demoUnavailablePath). The banner's
 * "Switch to" form sends neither, so its failures go to the landing page.
 */
export async function startDemo(formData: FormData): Promise<void> {
  const unavailable = demoUnavailablePath(formData.get("from"), formData.get("next"));
  const role = formData.get("role");
  if (!isDemoRole(role)) redirect(unavailable);
  const account = DEMO_ACCOUNTS[role];

  const admin = createAdminClient();
  if (!admin) redirect(unavailable);

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: account.email,
  });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    console.error("[demo] generateLink failed:", linkError?.message ?? "no token");
    redirect(unavailable);
  }

  const supabase = await createClient();
  const { error: verifyError } = await supabase.auth.verifyOtp({
    type: "email",
    token_hash: tokenHash,
  });
  if (verifyError) {
    console.error("[demo] verifyOtp failed:", verifyError.message);
    redirect(unavailable);
  }

  redirect(safeNextPath(formData.get("next"), account.landing));
}

/**
 * The demo's sample Culture Scan link (requirements P4, O8): a fresh one-time
 * code for the demo's open survey (wave 3), minted with the service key by
 * demo_survey_code() (script 027, service_role only), the way demo sign-in
 * mints a sign-in. Nothing is stored until the code is used, and the nightly
 * reset clears the answers and used codes. The code goes after '#' in the
 * redirect, so it never reaches a request log, and it is never logged here.
 */
export async function startDemoSurvey(): Promise<void> {
  const admin = createAdminClient();
  if (!admin) redirect("/?demo=unavailable");

  const { data: code, error } = await admin.rpc("demo_survey_code", { p_survey: DEMO_SURVEY_OPEN_ID });
  if (error || !isSurveyCode(code)) {
    console.error("[demo] demo_survey_code failed:", error?.code ?? "no code");
    redirect("/?demo=unavailable");
  }

  redirect(surveyCodePath(DEMO_SURVEY_OPEN_ID, code));
}

/**
 * Leaves the demo by signing out this browser only.
 *
 * scope: 'local' is load-bearing. The default, 'global', revokes every session
 * on the account, and every visitor shares the same account, so it would sign
 * out everyone else in the demo at that moment.
 */
export async function leaveDemo(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/");
}
