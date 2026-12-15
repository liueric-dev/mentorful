"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { creditErrorMessage } from "@/lib/pd-credit";

export type DecideState = { ok: true; decision: "approve" | "return" } | { ok: false; error: string } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The school lead approves a PD credit request, or returns it with a note (H7, task 48), on the SESSION client:
 * decide_pd_credit_request() (script 051) is the check (a lead of the request's school, not their own, still
 * sent, a note exactly when returned), so this adds no checks of its own. Approvals on /admin shows the result.
 */
export async function decideCreditRequest(_prev: DecideState, formData: FormData): Promise<DecideState> {
  const id = String(formData.get("request_id") ?? "");
  const decision = formData.get("decision") === "return" ? "return" : "approve";
  const note = decision === "return" ? String(formData.get("note") ?? "") : null;
  if (!UUID.test(id)) return { ok: false, error: "Missing request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_pd_credit_request", {
    p_request: id,
    p_decision: decision,
    p_note: note,
  });
  if (error) return { ok: false, error: creditErrorMessage(error) };
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/learning");
  return { ok: true, decision };
}
