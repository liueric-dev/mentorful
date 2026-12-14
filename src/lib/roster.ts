/**
 * The roster screen (requirements A4, A10): adding a teacher and setting roles.
 *
 * The database decides (script 033: add_to_roster, set_member_role,
 * school_roster); these checks only fail early with the same readable messages,
 * and turn the database's refusals into something to show the school lead.
 *
 * No email is ever sent. After adding someone, the lead passes on the sign-in
 * address (signInMessage); the teacher signs in at /login with that email, and
 * claim_my_profile() (032) links the login to the row.
 *
 * Pure data and helpers only: no imports, so `npm test` can load it directly.
 */

export const ROSTER_ROLES = ["teacher", "admin"] as const;

export type RosterRole = (typeof ROSTER_ROLES)[number];

export const DEFAULT_ROSTER_ROLE: RosterRole = "teacher";

export function isRosterRole(value: unknown): value is RosterRole {
  return value === "teacher" || value === "admin";
}

export type RosterEntry = {
  email: string;
  first_name: string;
  last_name: string;
  department: string | null;
  role: RosterRole;
};

export type RosterValidation = { ok: true; value: RosterEntry } | { ok: false; error: string };

/** The same shape add_to_roster accepts: something@something.something, no spaces. */
const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Checks the add-a-teacher form, as add_to_roster does: email lower-cased and trimmed, department optional. */
export function validateRosterEntry(fields: {
  email?: unknown;
  first_name?: unknown;
  last_name?: unknown;
  department?: unknown;
  role?: unknown;
}): RosterValidation {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const email = str(fields.email).toLowerCase();
  if (!email) return { ok: false, error: "Enter an email address." };
  if (!EMAIL_SHAPE.test(email)) return { ok: false, error: `"${email}" doesn't look like an email address.` };

  const first = str(fields.first_name);
  const last = str(fields.last_name);
  if (!first || !last) return { ok: false, error: "Enter a first and a last name." };

  const role = str(fields.role).toLowerCase() || DEFAULT_ROSTER_ROLE;
  if (!isRosterRole(role)) return { ok: false, error: "The role must be teacher or admin." };

  return {
    ok: true,
    value: { email, first_name: first, last_name: last, department: str(fields.department) || null, role },
  };
}

/** What the lead passes on after adding someone. `origin` is the site, e.g. https://mentorful.etotheric.com. */
export function signInMessage(origin: string, email: string): string {
  return `Tell them to sign in at ${origin.replace(/\/+$/, "")}/login with ${email}.`;
}

/**
 * A refusal from add_to_roster or set_member_role, for the lead. The functions
 * raise readable messages with these codes: 22023 bad input, 23505 already on
 * the roster, 42501 not allowed (not a lead, or your own role), P0002 not on
 * your school's roster. "permission denied" is a missing grant, not one of them.
 */
export function rosterErrorMessage(error: { code?: string; message: string }): string {
  const ours = ["22023", "23505", "42501", "P0002"];
  if (error.code && ours.includes(error.code) && !/^permission denied/i.test(error.message)) {
    return error.message;
  }
  if (error.code === "PGRST202") {
    return "The roster isn't available yet (the database hasn't been updated). Try again later.";
  }
  return `Something went wrong: ${error.message}`;
}
