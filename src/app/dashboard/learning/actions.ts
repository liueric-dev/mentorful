"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { creditErrorMessage } from "@/lib/pd-credit";

export type CreditActionState = { ok: false; error: string } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A teacher sends an ended cycle's hours to the school lead (H7, task 48), on the SESSION client:
 * send_pd_credit_request() (script 051) is the check on everything (the caller's school, the cycle has ended,
 * nothing already sent, something new to send) and freezes what it sends, so this adds no checks of its own. A
 * refusal comes back as its message and the review panel stays open; on success the page shows the cycle as sent.
 */
export async function sendCreditRequest(_prev: CreditActionState, formData: FormData): Promise<CreditActionState> {
  const cycleId = String(formData.get("cycle_id") ?? "");
  if (!UUID.test(cycleId)) return { ok: false, error: "Missing cycle." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("send_pd_credit_request", { p_cycle: cycleId });
  if (error) return { ok: false, error: creditErrorMessage(error) };
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/learning");
  redirect(`/dashboard/learning#cycle-${cycleId}`);
}

/** The teacher withdraws (deletes) their own request while it is sent (H7). withdraw_pd_credit_request() checks. */
export async function withdrawCreditRequest(_prev: CreditActionState, formData: FormData): Promise<CreditActionState> {
  const id = String(formData.get("request_id") ?? "");
  const cycleId = String(formData.get("cycle_id") ?? "");
  if (!UUID.test(id)) return { ok: false, error: "Missing request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_pd_credit_request", { p_request: id });
  if (error) return { ok: false, error: creditErrorMessage(error) };
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/learning");
  redirect(UUID.test(cycleId) ? `/dashboard/learning#cycle-${cycleId}` : "/dashboard/learning");
}
