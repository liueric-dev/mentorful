"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { submitBlocker } from "@/lib/strategic-tag";
import { draftRole, logContentFromForm } from "@/lib/log-content";

/**
 * Write paths for the teacher's conversation journal.
 *
 * Every action runs on the caller's SESSION client, so 011's policies are the
 * enforcement, not these functions. The checks here exist to fail early with a
 * readable message rather than to be the security boundary — an RLS denial
 * returns "no rows", which is a confusing thing to surface as an error.
 *
 * Nothing about WHO is in the conversation comes from the form. The client
 * sends a pairing id and prose; host, visitor, school and cycle are all read
 * off the pairing row server-side. A teacher could otherwise post a log into
 * somebody else's pair — RLS would reject it, but only because the predicate
 * happens to catch it, which is a thin place to rely on.
 */

export type ActionResult = { ok: true } | { ok: false; error: string };

async function me() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, profile: null as null | { id: string } };

  const { data: profile } = await supabase
    .from("profiles")
    .select("id")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  return { supabase, profile };
}

export async function createLog(formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await me();
  if (!profile) return { ok: false, error: "You need to be signed in." };

  const pairingId = String(formData.get("pairing_id") ?? "");
  if (!pairingId) return { ok: false, error: "Choose who the conversation was with." };

  // The pairing is read through RLS, so this only resolves for a pair the
  // caller is actually in. Everything structural is derived from it.
  const { data: pairing } = await supabase
    .from("pairings")
    .select("id, school_id, cycle_id, host_id, visitor_id, domain, strategic_tag")
    .eq("id", pairingId)
    .maybeSingle();

  if (!pairing) return { ok: false, error: "That pairing isn't one of yours." };
  if (pairing.host_id !== profile.id && pairing.visitor_id !== profile.id) {
    return { ok: false, error: "That pairing isn't one of yours." };
  }

  // V11 and V2: at least the vision or what was noticed, a domain (the form's,
  // else the pairing's; never empty) and a strategic tag.
  const content = logContentFromForm(formData, pairing.domain);
  if (!content.ok) return content;

  // status must be 'draft' on insert: 011's insert policy requires it, and the
  // submitted_at CHECK requires submitted_at to be null while it is.
  const { error } = await supabase.from("conversation_logs").insert({
    school_id: pairing.school_id,
    cycle_id: pairing.cycle_id,
    pairing_id: pairing.id,
    host_id: pairing.host_id,
    visitor_id: pairing.visitor_id,
    logged_by: profile.id,
    ...content.values,
    status: "draft",
    submitted_at: null,
    is_visit_debrief: false,
  });

  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };

  revalidatePath("/dashboard");
  return { ok: true };
}

/**
 * Saves changes to a draft (V4, V14). Only its author may, and only while it is
 * still a draft: 017's update policy enforces both, and 017/030's column grant
 * limits the update to the columns written here. The checks below give a
 * readable message instead of a silent "0 rows".
 *
 * Returns a result rather than throwing, as submitLog does, so the edit form can
 * show a refusal while keeping what was typed (V10).
 */
export async function updateDraft(formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await me();
  if (!profile) return { ok: false, error: "You need to be signed in." };

  const id = String(formData.get("log_id") ?? "");
  if (!id) return { ok: false, error: "Missing log." };

  // Read through RLS: only a log the caller is a party to resolves.
  const { data: log } = await supabase
    .from("conversation_logs")
    .select("id, status, logged_by, pairing_id")
    .eq("id", id)
    .maybeSingle();
  if (!log) return { ok: false, error: "That entry isn't one of yours." };
  const role = draftRole(log, profile.id);
  if (role === "submitted") return { ok: false, error: "That entry is already submitted, so it can't be changed." };
  if (role !== "editable") return { ok: false, error: "Only the person who wrote this draft can edit it." };

  // The pairing's domain is the fallback when the form sends none (V11).
  const { data: pairing } = log.pairing_id
    ? await supabase.from("pairings").select("domain").eq("id", log.pairing_id).maybeSingle()
    : { data: null };

  const content = logContentFromForm(formData, pairing?.domain ?? null);
  if (!content.ok) return content;

  const { data: updated, error } = await supabase
    .from("conversation_logs")
    .update(content.values)
    .eq("id", id)
    .eq("status", "draft")
    .select("id");

  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
  if (!updated || updated.length === 0) {
    return { ok: false, error: "That draft couldn't be changed. It may have just been submitted." };
  }

  revalidatePath("/dashboard");
  return { ok: true };
}

/**
 * Submits a draft. Returns a result rather than throwing: a thrown error from a
 * server action reaches the page as a generic message in production, and the
 * refusal below has to be readable. SubmitLogButton shows it beside the entry.
 */
export async function submitLog(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const { supabase, profile } = await me();
  if (!profile) return { ok: false, error: "You need to be signed in." };

  const id = String(formData.get("log_id") ?? "");
  if (!id) return { ok: false, error: "Missing log." };

  // V2: a draft needs a domain and a strategic tag before it is submitted.
  // Drafts saved before the tag was required may have none. Read through RLS:
  // only a log the caller is a party to resolves.
  const { data: draft } = await supabase
    .from("conversation_logs")
    .select("id, status, logged_by, domain, strategic_tag")
    .eq("id", id)
    .maybeSingle();
  if (!draft) return { ok: false, error: "That entry isn't one of yours." };
  // V13: only the author submits. 017 would turn the partner's update into a
  // silent "0 rows"; say why instead.
  const role = draftRole(draft, profile.id);
  if (role === "submitted") return { ok: false, error: "That entry is already submitted." };
  if (role !== "editable") return { ok: false, error: "Only the person who wrote this draft can submit it." };
  const blocker = submitBlocker(draft);
  if (blocker) return { ok: false, error: blocker };

  // 017's update policy only matches the author's drafts, so this can run
  // exactly once per log. submitted_at has to be set in the same statement or
  // conversation_logs_submitted_at_check rejects it.
  const { data: submitted, error } = await supabase
    .from("conversation_logs")
    .update({ status: "submitted", submitted_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "draft")
    .select("id");

  if (error) return { ok: false, error: `Couldn't submit: ${error.message}` };
  if (!submitted || submitted.length === 0) {
    return { ok: false, error: "That draft couldn't be submitted. It may have been submitted already." };
  }

  revalidatePath("/dashboard");
  return { ok: true };
}
