/**
 * Creates the two demo accounts behind the landing page's "Try as" buttons
 * (requirements M1, M3), and the few rows the demo teacher needs.
 *
 *   npm run demo:setup        create or update (idempotent)
 *   npm run demo:setup:dry    read-only: print what exists and what would be written
 *   npm run demo:remove       delete exactly what this script creates, plus anything
 *                             written by or about the two demo profiles since
 *
 * Requires SUPABASE_SERVICE_ROLE_KEY in .env.local: it creates auth users with
 * the admin API and writes past RLS. It writes to whatever project .env.local
 * points at, which for this copy is the live one.
 *
 * What it writes, all on fixed ids so a re-run converges rather than duplicating:
 *  - two auth users, email confirmed, NO password, app_metadata.demo_role set
 *    (`lead` / `teacher`). The app signs visitors in by minting a link with the
 *    service key (src/app/demo/actions.ts), so there is no password to protect.
 *  - two profiles in the demo school, linked by auth_user_id:
 *      lead    role admin,   is_demo false (like Morgan Reyes, so the map and the
 *              faculty lists don't show the school lead as a teacher)
 *      teacher role teacher, is_demo true  (shown with the other demo teachers)
 *  - two approved pairings in the seed cycle: the demo teacher hosts one Science
 *    colleague and visits another, so /dashboard has co-mentors and the log form
 *    has someone to log with.
 *  - one submitted conversation log on the second pairing, written by the
 *    colleague, so the journal is not empty.
 *  - the demo school's three Culture Scan surveys (requirements P5, S4; task 34):
 *      wave 1, the seed's (the baseline): closed (closes_at = its created_at),
 *        holding 50 synthetic respondents;
 *      wave 2, the follow-up: closed on a fixed past date. Its 46 synthetic
 *        respondents are written afterwards by `npm run synthetic:follow-up`;
 *        the report shows it, as the latest closed survey;
 *      wave 3, open, for visitors: the survey that was wave 2 before task 34
 *        (same id, so the landing card, demo_survey_code() and the reset still
 *        name it).
 *    --remove puts wave 1 back as the seed has it (draft, no close date) and
 *    deletes waves 2 and 3 with their answers. scripts/local-db.sh's
 *    demo_surveys() writes the same locally, follow-up answers included.
 *  - the seed cycle, Fall 2025, set to status `active` (task 19), so a demo teacher's
 *    pairing request (C3) lands in the cycle /admin, the map and the dashboard show.
 *    `--remove` puts it back to `complete`, as the seed has it.
 *
 * Names, emails and profile ids come from src/lib/demo.ts, which the app reads too.
 *
 * The nightly reset (scripts/021_demo_reset.sql, redefined by 035, 027 and 038) restores the demo school from
 * a snapshot of these rows plus the seed, and, since 041 (task 38), two earlier cycles of sample data. If you
 * change what this script writes, the reset will undo your change until the snapshot is retaken. Before 041
 * that meant re-running 035, 027 and 038 right after a reset; since 041, 035's preflight (one cycle) refuses,
 * so a retake needs a new script.
 */

import { createClient } from "@supabase/supabase-js";
import {
  DEMO_ACCOUNTS,
  DEMO_SCHOOL_ID,
  DEMO_SURVEY_BASELINE_ID,
  DEMO_SURVEY_FOLLOW_UP_ID,
  DEMO_SURVEY_OPEN_ID,
  type DemoRole,
} from "../src/lib/demo.ts";

// The seed's only cycle, Fall 2025: `complete` in the seed, `active` once set up. See db/mentorful_seed.sql.
const CYCLE_ID = "16ddcc27-4ccf-5879-8ede-2d13f22376a1";
const STRATEGIC_TAG = "AI Adoption";

// Seeded Science teachers the demo teacher is paired with.
const JACK_MARTIN = "efbda83e-cb1c-5732-812a-c20bf863e375";
const GRACE_CLARK = "580d4475-12d0-5e91-9c65-2a622a314b71";

const LEAD = DEMO_ACCOUNTS.lead;
const TEACHER = DEMO_ACCOUNTS.teacher;

const PAIRING_HOSTS = "d3300000-0000-4000-8000-000000000101"; // teacher hosts Jack
const PAIRING_VISITS = "d3300000-0000-4000-8000-000000000102"; // teacher visits Grace
const LOG_ID = "d3300000-0000-4000-8000-000000000201";

const SEEDED_AT = "2025-10-14T15:30:00Z";

// Waves 2 and 3, on fixed ids and times so a re-run converges. Same values as local-db.sh's demo_surveys().
// The follow-up closed on a fixed past date after wave 1's (2026-07-20); its synthetic answers come from
// `npm run synthetic:follow-up` (task 34).
const FOLLOW_UP = {
  id: DEMO_SURVEY_FOLLOW_UP_ID,
  school_id: DEMO_SCHOOL_ID,
  name: "School Culture Scan",
  wave: 2,
  status: "closed",
  closes_at: "2026-11-20T17:00:00Z",
  anonymity: "anonymous",
  created_at: "2026-10-05T13:00:00Z",
};
const OPEN = {
  id: DEMO_SURVEY_OPEN_ID,
  school_id: DEMO_SCHOOL_ID,
  name: "School Culture Scan",
  wave: 3,
  status: "active",
  closes_at: null,
  anonymity: "anonymous",
  created_at: "2026-12-13T00:00:00Z",
};

function profileRow(role: DemoRole, authUserId: string | null): Record<string, unknown> {
  const a = DEMO_ACCOUNTS[role];
  const common = {
    id: a.profileId,
    school_id: DEMO_SCHOOL_ID,
    first_name: a.firstName,
    last_name: a.lastName,
    email: a.email,
    auth_user_id: authUserId,
    onboarding_complete: true,
  };
  return role === "lead"
    ? {
        ...common,
        role: "admin",
        department: "Leadership",
        years_teaching: 14,
        archetype_id: "fixer",
        teaching_style: "architect",
        inspiration: null,
        strength_tags: null,
        personality_tags: null,
        is_demo: false,
      }
    : {
        ...common,
        role: "teacher",
        department: "Science",
        years_teaching: 6,
        archetype_id: "puzzler",
        teaching_style: "activator",
        inspiration: "Watching a student explain a lab result to the class in her own words.",
        strength_tags: ["Discussion Craft", "Mastery Checks"],
        personality_tags: ["Analyst", "Entertainer"],
        is_demo: true,
      };
}

const PAIRINGS = [
  {
    id: PAIRING_HOSTS,
    school_id: DEMO_SCHOOL_ID,
    cycle_id: CYCLE_ID,
    host_id: TEACHER.profileId,
    visitor_id: JACK_MARTIN,
    status: "approved",
    domain: "CLASSROOM",
    strategic_tag: STRATEGIC_TAG,
    approved_at: SEEDED_AT,
    created_at: SEEDED_AT,
  },
  {
    id: PAIRING_VISITS,
    school_id: DEMO_SCHOOL_ID,
    cycle_id: CYCLE_ID,
    host_id: GRACE_CLARK,
    visitor_id: TEACHER.profileId,
    status: "approved",
    domain: "COMMUNICATION",
    strategic_tag: STRATEGIC_TAG,
    approved_at: SEEDED_AT,
    created_at: SEEDED_AT,
  },
];

// Matches its pairing on (pairing, host, visitor, school, cycle): script 017's foreign key.
const LOG = {
  id: LOG_ID,
  school_id: DEMO_SCHOOL_ID,
  pairing_id: PAIRING_VISITS,
  cycle_id: CYCLE_ID,
  host_id: GRACE_CLARK,
  visitor_id: TEACHER.profileId,
  logged_by: GRACE_CLARK,
  domain: "COMMUNICATION",
  strategic_tag: STRATEGIC_TAG,
  vision:
    "Families hear about learning before they hear about problems: a short, specific note home in the first month for every student.",
  strength_noted:
    "Strengths: warm, specific openers; students co-wrote two of the notes; a clear routine for when replies come in.",
  more_frequently: "More: quick positive calls on Fridays; inviting families into one lab day per unit.",
  less_frequently: "Less: long emails that bury the one thing a family can do at home.",
  resources: "Support: share the note template with the department and try it with two families each.",
  is_visit_debrief: true,
  status: "submitted",
  submitted_at: "2025-10-21T20:10:00Z",
  created_at: "2025-10-21T20:10:00Z",
};

// ---------------------------------------------------------------- db

function loadEnv(): void {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // fine: env may already be exported
  }
}

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.\n" +
        "Add SUPABASE_SERVICE_ROLE_KEY to .env.local (Supabase -> Project Settings -> API).\n" +
        "It is server-only: never prefix it with NEXT_PUBLIC_."
    );
  }
  return { url, db: createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) };
}

type Db = ReturnType<typeof serviceClient>["db"];

function check<T>(label: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${label}: ${res.error.message}`);
  return res.data;
}

/** check() for a list result: never null once the call succeeded. */
function rows<T>(label: string, res: { data: T[] | null; error: { message: string } | null }): T[] {
  return check(label, res) ?? [];
}

async function findAuthUser(db: Db, email: string) {
  // A handful of users in this project; one page covers them. Fail loudly if not.
  const res = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (res.error) throw new Error(`listUsers: ${res.error.message}`);
  if (res.data.users.length >= 1000) throw new Error("listUsers: more than one page; paginate.");
  return res.data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase()) ?? null;
}

async function report(db: Db) {
  console.log("\nCurrent state:");
  for (const role of ["lead", "teacher"] as const) {
    const a = DEMO_ACCOUNTS[role];
    const user = await findAuthUser(db, a.email);
    const profile = check(
      "profile read",
      await db.from("profiles").select("id, auth_user_id, role, is_demo").eq("id", a.profileId).maybeSingle()
    );
    console.log(
      `  ${role.padEnd(7)} auth user: ${user ? `${user.id} demo_role=${user.app_metadata?.demo_role ?? "-"}` : "none"}` +
        `  profile: ${profile ? `linked=${profile.auth_user_id === user?.id} role=${profile.role} is_demo=${profile.is_demo}` : "none"}`
    );
  }
  const pairings = rows("pairings read", await db.from("pairings").select("id").in("id", [PAIRING_HOSTS, PAIRING_VISITS]));
  const logs = rows("logs read", await db.from("conversation_logs").select("id").eq("id", LOG_ID));
  console.log(`  pairings: ${pairings.length}/2   seeded log: ${logs.length}/1`);
  const cycle = check("cycle read", await db.from("cycles").select("status").eq("id", CYCLE_ID).maybeSingle());
  console.log(`  seed cycle status: ${cycle?.status ?? "missing"}`);

  const surveys = rows(
    "surveys read",
    await db
      .from("surveys")
      .select("id, wave, status, closes_at")
      .in("id", [DEMO_SURVEY_BASELINE_ID, DEMO_SURVEY_FOLLOW_UP_ID, DEMO_SURVEY_OPEN_ID])
  );
  for (const [label, id] of [
    ["baseline", DEMO_SURVEY_BASELINE_ID],
    ["follow-up", DEMO_SURVEY_FOLLOW_UP_ID],
    ["open", DEMO_SURVEY_OPEN_ID],
  ] as const) {
    const s = surveys.find((x) => x.id === id);
    console.log(
      `  survey ${label}: ${s ? `wave=${s.wave} status=${s.status} closes_at=${s.closes_at ?? "-"}` : "none"}`
    );
  }

  const counts: Record<string, number | null> = {};
  for (const t of ["profiles", "pairings", "conversation_logs"]) {
    const { count, error } = await db.from(t).select("*", { count: "exact", head: true });
    if (error) throw new Error(`${t} count: ${error.message}`);
    counts[t] = count;
  }
  console.log(`  totals: profiles ${counts.profiles}, pairings ${counts.pairings}, conversation_logs ${counts.conversation_logs}`);
}

async function preflight(db: Db) {
  const partners = rows(
    "partner read",
    await db.from("profiles").select("id, first_name, last_name, school_id").in("id", [JACK_MARTIN, GRACE_CLARK])
  );
  if (partners.length !== 2 || partners.some((p) => p.school_id !== DEMO_SCHOOL_ID)) {
    throw new Error("The two seeded Science colleagues are missing or not in the demo school. Aborting.");
  }
  const cycle = check("cycle read", await db.from("cycles").select("id, school_id").eq("id", CYCLE_ID).maybeSingle());
  if (!cycle || cycle.school_id !== DEMO_SCHOOL_ID) throw new Error("The seed cycle is missing. Aborting.");
  const wave1 = check(
    "wave 1 read",
    await db.from("surveys").select("id, school_id").eq("id", DEMO_SURVEY_BASELINE_ID).maybeSingle()
  );
  if (!wave1 || wave1.school_id !== DEMO_SCHOOL_ID) throw new Error("The seed's wave 1 survey is missing. Aborting.");

  // A profile may link to only one login (auth_user_id is unique), and the email
  // must not already belong to someone else's profile.
  for (const a of [LEAD, TEACHER]) {
    const clash = rows(
      "email clash read",
      await db.from("profiles").select("id").ilike("email", a.email).neq("id", a.profileId)
    );
    if (clash.length) throw new Error(`Another profile already uses ${a.email}. Aborting.`);
  }
}

async function setup(db: Db) {
  await preflight(db);

  for (const role of ["lead", "teacher"] as const) {
    const a = DEMO_ACCOUNTS[role];
    let user = await findAuthUser(db, a.email);
    if (!user) {
      const res = await db.auth.admin.createUser({
        email: a.email,
        email_confirm: true,
        app_metadata: { demo_role: role },
      });
      if (res.error || !res.data.user) throw new Error(`createUser ${a.email}: ${res.error?.message}`);
      user = res.data.user;
      console.log(`  created auth user ${a.email} (${user.id})`);
    } else {
      const res = await db.auth.admin.updateUserById(user.id, {
        email_confirm: true,
        app_metadata: { demo_role: role },
      });
      if (res.error) throw new Error(`updateUser ${a.email}: ${res.error.message}`);
      console.log(`  updated auth user ${a.email} (${user.id})`);
    }

    check("profile upsert", await db.from("profiles").upsert(profileRow(role, user.id), { onConflict: "id" }));
    console.log(`  upserted profile ${a.firstName} ${a.lastName} (${a.profileId})`);
  }

  check("pairings upsert", await db.from("pairings").upsert(PAIRINGS, { onConflict: "id" }));
  console.log("  upserted 2 pairings");
  check("log upsert", await db.from("conversation_logs").upsert(LOG, { onConflict: "id" }));
  console.log("  upserted 1 conversation log");

  // Wave 1 closes when it was created: a fixed past time, so a re-run writes the same value.
  const wave1 = check(
    "wave 1 read",
    await db.from("surveys").select("created_at").eq("id", DEMO_SURVEY_BASELINE_ID).maybeSingle()
  );
  if (!wave1?.created_at) throw new Error("The seed's wave 1 survey has no created_at. Aborting.");
  check(
    "wave 1 close",
    await db.from("surveys").update({ status: "closed", closes_at: wave1.created_at }).eq("id", DEMO_SURVEY_BASELINE_ID)
  );
  console.log("  closed survey wave 1");
  check("wave 2 upsert", await db.from("surveys").upsert(FOLLOW_UP, { onConflict: "id" }));
  console.log("  upserted survey wave 2 (the follow-up, closed; its answers: npm run synthetic:follow-up)");
  check("wave 3 upsert", await db.from("surveys").upsert(OPEN, { onConflict: "id" }));
  console.log("  upserted survey wave 3 (open)");
  check("cycle update", await db.from("cycles").update({ status: "active" }).eq("id", CYCLE_ID));
  console.log("  set the seed cycle to active");
}

async function remove(db: Db) {
  // The surveys: wave 1 back as the seed has it, waves 2 and 3 and their answers (synthetic or not) gone.
  const added = [DEMO_SURVEY_FOLLOW_UP_ID, DEMO_SURVEY_OPEN_ID];
  const answers = rows(
    "waves 2 and 3 answers delete",
    await db.from("survey_responses").delete().in("survey_id", added).select("id")
  );
  console.log(`  deleted ${answers.length} wave 2 and 3 survey answer(s)`);
  const removed = rows("waves 2 and 3 delete", await db.from("surveys").delete().in("id", added).select("id"));
  console.log(`  deleted ${removed.length} survey(s) (waves 2 and 3)`);
  check(
    "wave 1 reopen",
    await db.from("surveys").update({ status: "draft", closes_at: null }).eq("id", DEMO_SURVEY_BASELINE_ID)
  );
  console.log("  put survey wave 1 back as seeded (draft, no close date)");

  const ids = [LEAD.profileId, TEACHER.profileId];
  const inList = `(${ids.join(",")})`;

  // Anything written by or about the demo profiles, not only the seeded rows:
  // visitors may have logged conversations or requested pairings since.
  const logs = rows(
    "logs delete",
    await db
      .from("conversation_logs")
      .delete()
      .or(`host_id.in.${inList},visitor_id.in.${inList},logged_by.in.${inList}`)
      .select("id")
  );
  console.log(`  deleted ${logs.length} conversation log(s)`);

  const pairings = rows(
    "pairings delete",
    await db
      .from("pairings")
      .delete()
      .or(`host_id.in.${inList},visitor_id.in.${inList},requested_by.in.${inList}`)
      .select("id")
  );
  console.log(`  deleted ${pairings.length} pairing(s)`);

  // A pairing between two other teachers that the demo lead approved still
  // points at the lead (approved_by). Report it rather than rewrite someone
  // else's row.
  const approved = rows("approved_by read", await db.from("pairings").select("id").in("approved_by", ids));
  if (approved.length) {
    throw new Error(
      `${approved.length} other pairing(s) have approved_by set to a demo profile: ${approved.map((p) => p.id).join(", ")}. ` +
        "Decide what to do with them, then re-run."
    );
  }

  const profiles = rows("profiles delete", await db.from("profiles").delete().in("id", ids).select("id"));
  console.log(`  deleted ${profiles.length} profile(s)`);

  check("cycle update", await db.from("cycles").update({ status: "complete" }).eq("id", CYCLE_ID));
  console.log("  set the seed cycle back to complete");

  for (const a of [LEAD, TEACHER]) {
    const user = await findAuthUser(db, a.email);
    if (!user) continue;
    const res = await db.auth.admin.deleteUser(user.id);
    if (res.error) throw new Error(`deleteUser ${a.email}: ${res.error.message}`);
    console.log(`  deleted auth user ${a.email}`);
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const removing = args.has("--remove");

  loadEnv();
  const { url, db } = serviceClient();
  console.log(`Project: ${new URL(url).host}`);
  console.log(`Mode: ${dryRun ? "dry run (read-only)" : removing ? "REMOVE" : "setup"}`);

  if (dryRun) {
    await report(db);
    console.log("\nWould write:");
    console.log(`  auth users: ${LEAD.email} (demo_role=lead), ${TEACHER.email} (demo_role=teacher); no password`);
    console.log(`  profiles:   ${LEAD.firstName} ${LEAD.lastName} (admin), ${TEACHER.firstName} ${TEACHER.lastName} (teacher, Science)`);
    console.log(`  pairings:   ${TEACHER.firstName} hosts Jack Martin; ${TEACHER.firstName} visits Grace Clark (approved, Fall 2025)`);
    console.log("  log:        1 submitted, by Grace Clark, on the second pairing");
    console.log("  surveys:    wave 1 closed (closes_at = its created_at); wave 2 closed (the follow-up) and wave 3 open,");
    console.log("              on fixed ids. Then run `npm run synthetic:follow-up` for wave 2's answers.");
    console.log("  cycle:      Fall 2025 set to active");
    await preflight(db);
    console.log("\nPreflight passed. Nothing written.");
    return;
  }

  if (removing) await remove(db);
  else await setup(db);
  await report(db);
}

main().catch((err) => {
  console.error(`\nFailed: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
