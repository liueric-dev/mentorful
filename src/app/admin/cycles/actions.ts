"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { cycleInsertMessage, validateCycle } from "@/lib/cycles";

export type CreateCycleState = { ok: true; name: string } | { ok: false; error: string } | null;

/**
 * Creates a cycle (requirement C1) on the caller's SESSION client, so the
 * database's "admin writes cycles" policy (009) is the check: an admin of the
 * row's school. The role check below only exists to fail early with a readable
 * message.
 *
 * school_id comes from the caller's own profile, never from the form.
 * academic_year is left null.
 */
export async function createCycle(_prev: CreateCycleState, formData: FormData): Promise<CreateCycleState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You need to be signed in." };

  const { data: me } = await supabase
    .from("profiles")
    .select("school_id, role")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!me || me.role !== "admin") {
    return { ok: false, error: "Only your school's lead can set up cycles." };
  }
  if (!me.school_id) return { ok: false, error: "Your profile isn't attached to a school yet." };

  const checked = validateCycle({
    name: formData.get("name"),
    starts_at: formData.get("starts_at"),
    ends_at: formData.get("ends_at"),
    strategic_priority: formData.get("strategic_priority"),
    status: formData.get("status"),
  });
  if (!checked.ok) return checked;

  const { error } = await supabase.from("cycles").insert({
    school_id: me.school_id,
    ...checked.value,
  });

  if (error) {
    // 42501: the row-level security policy refused it.
    if (error.code === "42501" || /row-level security/i.test(error.message)) {
      return { ok: false, error: "Only your school's lead can set up cycles, so this one wasn't saved." };
    }
    // 23514 from cycles_dates_check (036): the same words as the form's own check.
    const known = cycleInsertMessage(error);
    if (known) return { ok: false, error: known };
    return { ok: false, error: `Couldn't save the cycle: ${error.message}` };
  }

  revalidatePath("/admin/cycles");
  revalidatePath("/admin");
  return { ok: true, name: checked.value.name };
}
