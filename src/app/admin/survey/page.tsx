import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SiteHeader from "@/components/SiteHeader";
import { isSurveyClosed } from "@/lib/survey-status";
import { isDemoSchool } from "@/lib/survey-send";
import { DEMO_CLOSE_NOTE, nextWave, todayUtc } from "@/lib/survey-launch";
import SendLinksForm from "./SendLinksForm";
import LaunchSurveyForm from "./LaunchSurveyForm";
import CloseSurveyForm from "./CloseSurveyForm";

export const dynamic = "force-dynamic";

// Sending runs in this page's server action, paced for Resend; it stops starting
// new sends after 45 seconds (src/lib/survey-send.ts), inside this limit.
export const maxDuration = 60;

export const metadata = { title: "Culture Scan" };

/**
 * The school lead's Culture Scan screen (requirement P4, task 21): the school's
 * surveys, and for an open one, who on the roster has been sent their personal
 * link, with a button to email the rest. Same gate as /admin/people. Everything
 * runs on the SESSION client: school_roster() (033) and
 * survey_invitations_sent() (027) check that the caller is a lead of this school.
 * "Sent" means the person has an invitation; nothing here shows or stores a
 * link. One link per person and survey; there is no resend (P13).
 *
 * The demo school never emails: the button issues fresh links for the whole
 * roster every time and shows them on the page.
 *
 * The lead also starts the next wave and closes an open one here (requirement
 * S4, task 35): launch_survey() and close_survey() (script 038). No survey of
 * the demo school can be closed (the function refuses; the page says so in
 * place of the button).
 */

type Member = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  role: string | null;
};

type Survey = {
  id: string;
  name: string;
  wave: number | null;
  status: string | null;
  closes_at: string | null;
  created_at: string | null;
};

function fullName(m: Member) {
  return [m.first_name, m.last_name].filter(Boolean).join(" ") || "—";
}

function formatDate(iso: string | null) {
  if (!iso) return "no close date";
  // UTC: a close date picked here closes at the end of that day, UTC (src/lib/survey-launch.ts).
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export default async function AdminSurveyPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/survey");

  const { data: me } = await supabase
    .from("profiles")
    .select("id, school_id, role")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (me?.role !== "admin") redirect("/dashboard?notice=admin-only");

  if (!me.school_id) {
    return (
      <>
        <SiteHeader />
        <main className="wrap adm-denied">
          <h1>Culture Scan</h1>
          <p>Your profile isn’t attached to a school yet.</p>
        </main>
      </>
    );
  }

  const demo = isDemoSchool(me.school_id);
  const now = new Date();

  const [{ data: surveyRows, error: surveyError }, { data: rosterRows, error: rosterError }] = await Promise.all([
    supabase
      .from("surveys")
      .select("id, name, wave, status, closes_at, created_at")
      .eq("school_id", me.school_id)
      .order("wave", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false }),
    supabase.rpc("school_roster"),
  ]);
  const surveys = (surveyRows ?? []) as Survey[];
  const roster = (rosterRows ?? []) as Member[];

  const open = surveys.filter((s) => !isSurveyClosed(s, now));
  const sentBySurvey = new Map<string, Set<string> | null>();
  await Promise.all(
    open.map(async (s) => {
      const { data, error } = await supabase.rpc("survey_invitations_sent", { p_survey: s.id });
      sentBySurvey.set(s.id, error ? null : new Set(((data ?? []) as { profile_id: string }[]).map((r) => r.profile_id)));
    })
  );

  return (
    <>
      <SiteHeader />
      <main className="wrap adm">
        <header className="adm-head">
          <p className="mono adm-eyebrow">
            <Link href="/admin">Leadership dashboard</Link> / Culture Scan
          </p>
          <h1>Culture Scan</h1>
          <p className="adm-sub">
            Each person on your roster gets their own link by email. It works once and doesn’t sign
            them in: opening it swaps it for an anonymous code, and answers are never stored with a
            name. One link per person; a link can’t be sent again.
          </p>
          {demo ? (
            <p className="tch-notice" role="status">
              In the demo these links are shown here; a real school emails them. Each press makes fresh
              links for everyone, and earlier demo links stop working.
            </p>
          ) : null}
        </header>

        {surveyError ? null : (
          <section className="adm-card">
            <div className="adm-card-head">
              <h2>Start the next Culture Scan</h2>
            </div>
            <p className="adm-lede">
              The same 26 questions as every wave, so the waves can be compared. Each person gets a new link for it.
            </p>
            <LaunchSurveyForm nextWave={nextWave(surveys)} minDate={todayUtc(now)} />
          </section>
        )}

        {surveyError ? (
          <p className="tch-error">Couldn’t load your school’s surveys.</p>
        ) : surveys.length === 0 ? (
          <section className="adm-card">
            <p className="adm-lede">Your school has no Culture Scan yet.</p>
          </section>
        ) : (
          <section className="adm-card">
            <div className="adm-card-head">
              <h2>Your school’s surveys</h2>
            </div>
            <table className="cyc-table">
              <thead>
                <tr>
                  <th>Wave</th>
                  <th>Survey</th>
                  <th>Status</th>
                  <th>Closes</th>
                </tr>
              </thead>
              <tbody>
                {surveys.map((s) => (
                  <tr key={s.id}>
                    <td>{s.wave ?? "—"}</td>
                    <td>{s.name}</td>
                    <td>{isSurveyClosed(s, now) ? "closed" : "open"}</td>
                    <td>{formatDate(s.closes_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {open.map((s) => {
          const sent = sentBySurvey.get(s.id) ?? null;
          const withEmail = roster.filter((m) => m.email);
          const sentCount = sent ? roster.filter((m) => sent.has(m.id)).length : 0;
          const notSent = sent ? withEmail.filter((m) => !sent.has(m.id)).length : 0;
          const label = demo
            ? `Show links for the ${withEmail.length} on the roster`
            : `Email links to the ${notSent} not yet sent`;
          return (
            <section key={s.id} className="adm-card">
              <div className="adm-card-head">
                <h2>
                  {s.name}
                  {s.wave != null ? ` · wave ${s.wave}` : ""}
                </h2>
                {rosterError || !sent ? null : (
                  <span className="mono adm-count">
                    {roster.length} on the roster · {sentCount} sent
                  </span>
                )}
              </div>

              {demo ? (
                <p className="svl-note">{DEMO_CLOSE_NOTE}</p>
              ) : (
                <CloseSurveyForm surveyId={s.id} />
              )}

              {rosterError || !sent ? (
                <p className="tch-error">Couldn’t load the roster or who has a link.</p>
              ) : (
                <>
                  <SendLinksForm
                    surveyId={s.id}
                    label={label}
                    disabled={demo ? withEmail.length === 0 : notSent === 0}
                  />
                  {!demo && notSent === 0 ? (
                    <p className="adm-lede">Everyone on the roster has been sent a link.</p>
                  ) : null}
                  <table className="cyc-table ppl-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Role</th>
                        <th>Link</th>
                      </tr>
                    </thead>
                    <tbody>
                      {roster.map((m) => (
                        <tr key={m.id}>
                          <td>{fullName(m)}</td>
                          <td className="ppl-email">{m.email ?? "—"}</td>
                          <td>{m.role ?? "—"}</td>
                          <td>{sent.has(m.id) ? "sent" : m.email ? "not sent" : "no email"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </section>
          );
        })}
      </main>
    </>
  );
}
