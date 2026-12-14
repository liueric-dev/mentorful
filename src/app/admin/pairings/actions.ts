"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isRlsRefusal } from "@/lib/pairings";

export type ReviewState = { ok: true } | { ok: false; error: string } | null;

/**
 * The school lead approves or rejects a pairing request (requirement C3), on
 * the caller's SESSION client, so 019/031/040's "admin updates pairings" policy
 * is the check: an admin of the pairing's school, with the cycle in that school
 * and both people teachers of it (040). A request with a lead in it (someone
 * made a lead after asking, C12) is refused, approve or reject. The role check here only fails early with a readable message.
 *
 * Both only touch a request that is still pending, so a second click (or a
 * second tab) can't overturn a decision already made.
 */
async function review(formData: FormData, decision: "approved" | "rejected"): Promise<ReviewState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You need to be signed in." };

  const { data: me } = await supabase
    .from("profiles")
    .select("id, school_id, role")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!me || me.role !== "admin") return { ok: false, error: "Only your school's lead can approve pairings." };
  if (!me.school_id) return { ok: false, error: "Your profile isn't attached to a school yet." };

  const id = String(formData.get("pairing_id") ?? "");
  if (!id) return { ok: false, error: "Missing pairing." };

  const changes =
    decision === "approved"
      ? { status: "approved", approved_by: me.id, approved_at: new Date().toISOString() }
      : { status: "rejected" };

  const { data, error } = await supabase
    .from("pairings")
    .update(changes)
    .eq("id", id)
    .eq("school_id", me.school_id)
    .eq("status", "pending")
    .select("id");

  if (error) {
    if (isRlsRefusal(error)) {
      return { ok: false, error: "Your school didn't accept this. Both people must be teachers in your school." };
    }
    return { ok: false, error: `Couldn't save the decision: ${error.message}` };
  }
  if (!data || data.length === 0) {
    return { ok: false, error: "This request was already handled, or isn't in your school." };
  }

  revalidatePath("/admin/pairings");
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function approvePairing(_prev: ReviewState, formData: FormData): Promise<ReviewState> {
  return review(formData, "approved");
}

export async function rejectPairing(_prev: ReviewState, formData: FormData): Promise<ReviewState> {
  return review(formData, "rejected");
}
