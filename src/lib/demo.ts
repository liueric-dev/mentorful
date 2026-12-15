/**
 * Demo mode (requirements M1, M3): the one place the two demo accounts are defined.
 *
 * The landing page's "Try as" buttons, the demo banner and
 * `scripts/setup-demo-accounts.ts` all read this file, so the names, emails and
 * ids cannot drift apart.
 *
 * How a visitor gets in: the accounts have no password. The server mints a
 * sign-in link with the service key (`generateLink`, which sends no email) and
 * redeems it itself (`verifyOtp`). Every visitor shares one real session per
 * account, so anything a visitor can change about the account (a password, say)
 * must not be something sign-in depends on. Nothing here does.
 *
 * The emails are on a subdomain with no mailbox: nobody can receive mail there,
 * so a confirmation sent to the old address (Supabase's "secure email change")
 * can never be clicked, and a visitor cannot move the account to their own
 * address. They are deliberately not on the client's mentorful.co domain.
 *
 * Pure data and helpers only: no imports, so `npm test` can load it directly.
 */

export type DemoRole = "lead" | "teacher";

export type DemoAccount = {
  role: DemoRole;
  email: string;
  /** Fixed `profiles.id`, written by the setup script. */
  profileId: string;
  firstName: string;
  lastName: string;
  /** How the banner names the role. */
  roleLabel: string;
  /** Where "Try as" lands. */
  landing: string;
};

export const DEMO_SCHOOL_ID = "a0000000-0000-0000-0000-000000000001";

/**
 * The demo school's three Culture Scan surveys (requirements P5, S4; tasks 11 and 34). The setup script writes
 * all three; the nightly reset clears visitors' answers.
 *  - the baseline, wave 1 (the seed's survey): closed, holding 50 synthetic respondents;
 *  - the follow-up, wave 2: closed, holding 46 synthetic respondents "one mentoring cycle later" (the
 *    report shows it, as the latest closed survey);
 *  - the open survey, wave 3, for visitors (the landing card's sample link). Its id is the one wave 2 had
 *    before task 34, so everything that names it kept working.
 */
export const DEMO_SURVEY_BASELINE_ID = "ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f";
export const DEMO_SURVEY_FOLLOW_UP_ID = "d3300000-0000-4000-8000-000000000302";
export const DEMO_SURVEY_OPEN_ID = "d3300000-0000-4000-8000-000000000301";

/**
 * The demo's "today" for the leadership page's cycle phase (requirement M8, task 47): two days after Fall 2025
 * ended (2025-12-20), so every demo number is true as it stands. Survey states use the real clock.
 */
export const DEMO_TODAY = "2025-12-22";

/** The header line the demo school's leadership page shows. */
export const DEMO_DATE_NOTE = "Demo date: Dec 22, 2025, two days after Fall 2025 ended.";

export const DEMO_ACCOUNTS: Record<DemoRole, DemoAccount> = {
  lead: {
    role: "lead",
    email: "lead@demo.etotheric.com",
    profileId: "d3300000-0000-4000-8000-000000000001",
    firstName: "Imani",
    lastName: "Ellis",
    roleLabel: "school lead",
    landing: "/admin",
  },
  teacher: {
    role: "teacher",
    email: "teacher@demo.etotheric.com",
    profileId: "d3300000-0000-4000-8000-000000000002",
    firstName: "Priya",
    lastName: "Shah",
    roleLabel: "teacher",
    landing: "/dashboard",
  },
};

export function isDemoRole(value: unknown): value is DemoRole {
  return value === "lead" || value === "teacher";
}

export function otherDemoRole(role: DemoRole): DemoRole {
  return role === "lead" ? "teacher" : "lead";
}

/**
 * The demo role of a signed-in user, read from their JWT claims, or null.
 *
 * It keys on `app_metadata.demo_role`, which the setup script sets with the
 * service key. A user can edit their own `user_metadata` but not
 * `app_metadata`, so this cannot be claimed by an ordinary account.
 */
export function demoRoleFromClaims(claims: unknown): DemoRole | null {
  if (!claims || typeof claims !== "object") return null;
  const appMetadata = (claims as { app_metadata?: unknown }).app_metadata;
  if (!appMetadata || typeof appMetadata !== "object") return null;
  const role = (appMetadata as { demo_role?: unknown }).demo_role;
  return isDemoRole(role) ? role : null;
}

/** "Demo school, signed in as Imani Ellis, school lead" */
export function demoBannerText(role: DemoRole): string {
  const a = DEMO_ACCOUNTS[role];
  return `Demo school, signed in as ${a.firstName} ${a.lastName}, ${a.roleLabel}`;
}
