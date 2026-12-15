"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { CONCERN_DOMAINS } from "@/lib/domains";
import {
  NO_ACTIVE_CYCLE,
  duplicateMessage,
  isRlsRefusal,
  pickActiveCycle,
  requestCycleRefusal,
  validatePairingRequest,
} from "@/lib/pairings";

export type RequestPairingState = { ok: true; colleague: string } | { ok: false; error: string } | null;

/**
 * A teacher asks for a pairing (requirement C3), on the caller's SESSION client,
 * so the database's "teacher requests own pairing" policy (016/019/031/040) is
 * the check: pending, requested by you, you one of the two, the cycle in your
 * school and both people teachers of your school (040: leads are never paired).
 *
 * Only the colleague, the direction, the domain and the tag come from the
 * form. The cycle is the school's active one, read here (never a cycle id from
 * the client); school_id comes from that cycle; requested_by and your side of
 * the pairing are your own profile.
 */
export async function requestPairing(formData: FormData): Promise<RequestPairingState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You need to be signed in." };

  const { data: me } = await supabase
    .from("profiles")
    .select("id, school_id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!me) return { ok: false, error: "No teacher profile is linked to your account." };
  if (!me.school_id) return { ok: false, error: "Your profile isn't attached to a school yet." };

  const { data: cycles } = await supabase
    .from("cycles")
    .select("id, school_id, name, status, starts_at, ends_at, created_at")
    .eq("school_id", me.school_id);
  const cycle = pickActiveCycle(cycles);
  if (!cycle) return { ok: false, error: NO_ACTIVE_CYCLE };
  // C13 (task 46): an active cycle whose end date has passed takes no more requests.
  const ended = requestCycleRefusal(cycle, new Date().toISOString().slice(0, 10));
  if (ended) return { ok: false, error: ended };

  const checked = validatePairingRequest(
    {
      colleague_id: formData.get("colleague_id"),
      direction: formData.get("direction"),
      domain: formData.get("domain"),
      strategic_tag: formData.get("strategic_tag"),
    },
    { meId: me.id, domains: CONCERN_DOMAINS }
  );
  if (!checked.ok) return checked;
  const req = checked.value;
  const colleagueId = req.host_id === me.id ? req.visitor_id : req.host_id;

  // Early, readable check that the colleague is a teacher in your school. The
  // policy counts the two people's teachers through the same view (040), so it
  // is the real check.
  const { data: colleague } = await supabase
    .from("faculty_directory")
    .select("id, first_name, last_name, role")
    .eq("id", colleagueId)
    .maybeSingle();
  if (!colleague) return { ok: false, error: "That colleague isn't on your school's roster." };
  if (colleague.role !== "teacher") return { ok: false, error: "You can only pair with a teacher." };

  const { error } = await supabase.from("pairings").insert({
    school_id: cycle.school_id,
    cycle_id: cycle.id,
    host_id: req.host_id,
    visitor_id: req.visitor_id,
    requested_by: me.id,
    status: "pending",
    domain: req.domain,
    strategic_tag: req.strategic_tag,
  });

  if (error) {
    // 23505: C4's unique key on (cycle, host, visitor). The existing pairing is
    // one you're in, so it's readable; its status picks the message.
    if (error.code === "23505") {
      const { data: existing } = await supabase
        .from("pairings")
        .select("status")
        .eq("cycle_id", cycle.id)
        .eq("host_id", req.host_id)
        .eq("visitor_id", req.visitor_id)
        .maybeSingle();
      return { ok: false, error: duplicateMessage(existing?.status) };
    }
    if (isRlsRefusal(error)) {
      return {
        ok: false,
        error:
          "Your school didn't accept this request. You have to be one of the two, and both of you must be teachers in your school.",
      };
    }
    return { ok: false, error: `Couldn't send the request: ${error.message}` };
  }

  revalidatePath("/dashboard");
  revalidatePath("/admin/pairings");
  revalidatePath("/admin");
  const name = [colleague.first_name, colleague.last_name].filter(Boolean).join(" ").trim() || "your colleague";
  return { ok: true, colleague: name };
}
