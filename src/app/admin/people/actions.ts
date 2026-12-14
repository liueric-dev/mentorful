"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isRosterRole, rosterErrorMessage, validateRosterEntry } from "@/lib/roster";

export type AddToRosterState = { ok: true; email: string } | { ok: false; error: string } | null;
export type SetRoleState = { ok: true } | { ok: false; error: string };

/**
 * Adds a roster row (requirement A4) through add_to_roster() (script 033) on the
 * caller's SESSION client: the function is the check (a school lead, their own
 * school, no duplicate email). Sends no email; the page shows the address to
 * pass on.
 */
export async function addToRoster(_prev: AddToRosterState, formData: FormData): Promise<AddToRosterState> {
  const checked = validateRosterEntry({
    email: formData.get("email"),
    first_name: formData.get("first_name"),
    last_name: formData.get("last_name"),
    department: formData.get("department"),
    role: formData.get("role"),
  });
  if (!checked.ok) return checked;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You need to be signed in." };

  const v = checked.value;
  const { error } = await supabase.rpc("add_to_roster", {
    p_email: v.email,
    p_first: v.first_name,
    p_last: v.last_name,
    p_department: v.department,
    p_role: v.role,
  });
  if (error) return { ok: false, error: rosterErrorMessage(error) };

  revalidatePath("/admin/people");
  return { ok: true, email: v.email };
}

/**
 * Sets teacher or admin on a profile of the lead's school (requirements A4,
 * A10) through set_member_role() (script 033), which refuses the caller's own
 * row and any other school's.
 */
export async function setMemberRole(profileId: string, role: string): Promise<SetRoleState> {
  if (!isRosterRole(role)) return { ok: false, error: "The role must be teacher or admin." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You need to be signed in." };

  const { error } = await supabase.rpc("set_member_role", { p_profile: profileId, p_role: role });
  if (error) return { ok: false, error: rosterErrorMessage(error) };

  revalidatePath("/admin/people");
  return { ok: true };
}
