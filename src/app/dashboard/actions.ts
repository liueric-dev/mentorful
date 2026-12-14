"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { submitBlocker, tagFromForm } from "@/lib/strategic-tag";

/**
 * Write paths for the teacher's conversation journal.
 *
 * Both actions run on the caller's SESSION client, so 011's policies are the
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

  const text = (k: string) => {
    const v = String(formData.get(k) ?? "").trim();
    return v.length ? v : null;
  };

  const vision = text("vision");
  const strength = text("strength_noted");
  if (!vision && !strength) {
    return { ok: false, error: "Add at least what you're working toward or what you noticed." };
  }

  const domain = String(formData.get("domain") ?? "") || pairing.domain;

  // V2: the tag comes from the form (prefilled with the pairing's tag, else the
  // cycle's priority), trimmed, and is required.
  const tag = tagFromForm(formData.get("strategic_tag"));
  if (!tag.ok) return tag;

  // status must be 'draft' on insert: 011's insert policy requires it, and the
  // submitted_at CHECK requires submitted_at to be null while it is.
  const { error } = await supabase.from("conversation_logs").insert({
    school_id: pairing.school_id,
    cycle_id: pairing.cycle_id,
    pairing_id: pairing.id,
    host_id: pairing.host_id,
    visitor_id: pairing.visitor_id,
    logged_by: profile.id,
    domain,
    strategic_tag: tag.tag,
    vision,
    strength_noted: strength,
    more_frequently: text("more_frequently"),
    less_frequently: text("less_frequently"),
    resources: text("resources"),
    status: "draft",
    submitted_at: null,
    is_visit_debrief: false,
  });

  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };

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
    .select("id, status, domain, strategic_tag")
    .eq("id", id)
    .maybeSingle();
  if (!draft) return { ok: false, error: "That entry isn't one of yours." };
  if (draft.status !== "draft") return { ok: false, error: "That entry is already submitted." };
  const blocker = submitBlocker(draft);
  if (blocker) return { ok: false, error: blocker };

  // 017's update policy only matches the author's drafts, so this can run
  // exactly once per log. submitted_at has to be set in the same statement or
  // conversation_logs_submitted_at_check rejects it.
  const { error } = await supabase
    .from("conversation_logs")
    .update({ status: "submitted", submitted_at: new Date().toISOString() })
    .eq("id", id);

  if (error) return { ok: false, error: `Couldn't submit: ${error.message}` };

  revalidatePath("/dashboard");
  return { ok: true };
}
