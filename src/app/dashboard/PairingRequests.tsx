import { createClient } from "@/lib/supabase/server";
import { DOMAIN_LABEL } from "@/lib/domains";
import { defaultStrategicTag } from "@/lib/strategic-tag";
import {
  NO_ACTIVE_CYCLE,
  canRequestPairing,
  pairableColleagues,
  pickActiveCycle,
  requestStatusLabel,
} from "@/lib/pairings";
import PairingRequestForm from "./PairingRequestForm";

/**
 * The teacher's pairing requests (requirement C3): the form to ask for one and
 * the requests not yet approved. Kept out of page.tsx so the dashboard only
 * renders it.
 *
 * Reads run on the session client. Pairings are readable by either person in
 * them (011), so both see a request as waiting or not approved; approved ones
 * already show as co-mentors. Colleagues come from faculty_directory (031).
 *
 * Only teachers are paired (C11, task 37; script 040's policies enforce it):
 * the form offers teachers only, and a school lead sees a line instead of it.
 * The viewer's own role is read off their own row in the same view.
 */

type Person = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  department: string | null;
  role: string | null;
};

type Request = {
  id: string;
  host_id: string;
  visitor_id: string;
  requested_by: string | null;
  domain: string | null;
  strategic_tag: string | null;
  status: string;
  cycle_id: string | null;
  created_at: string | null;
};

function fullName(p: Person | undefined) {
  if (!p) return "A colleague";
  return [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || "A colleague";
}

export default async function PairingRequests({ meId, schoolId }: { meId: string; schoolId: string | null }) {
  if (!schoolId) return null;
  const supabase = await createClient();

  const [{ data: cycleRows }, { data: peopleRows }, { data: requestRows }] = await Promise.all([
    supabase
      .from("cycles")
      .select("id, name, status, starts_at, created_at, strategic_priority")
      .eq("school_id", schoolId),
    supabase
      .from("faculty_directory")
      .select("id, first_name, last_name, department, role")
      .order("last_name")
      .order("first_name"),
    supabase
      .from("pairings")
      .select("id, host_id, visitor_id, requested_by, domain, strategic_tag, status, cycle_id, created_at")
      .or(`host_id.eq.${meId},visitor_id.eq.${meId}`)
      .in("status", ["pending", "rejected"])
      .order("created_at", { ascending: false }),
  ]);

  const cycles = cycleRows ?? [];
  const active = pickActiveCycle(cycles);
  const cycleName = new Map(cycles.map((c) => [c.id as string, c.name as string]));
  const people = (peopleRows ?? []) as Person[];
  const byId = new Map(people.map((p) => [p.id, p]));
  const requests = (requestRows ?? []) as Request[];

  const isTeacher = canRequestPairing(byId.get(meId)?.role);
  const colleagues = pairableColleagues(people, meId).map((p) => ({
    id: p.id,
    name: fullName(p),
    department: p.department,
  }));

  return (
    <section className="tch-card">
      <div className="tch-card-head">
        <h2>Pairing requests</h2>
        <span className="mono">{active ? active.name : "No active cycle"}</span>
      </div>

      {isTeacher ? (
        <>
          <p className="tch-lede">
            Ask to pair with a colleague this cycle. Your school lead approves it, then you both see it
            under your co-mentors.
          </p>
          {active ? (
            <PairingRequestForm
              colleagues={colleagues}
              defaultTag={defaultStrategicTag(null, active.strategic_priority)}
            />
          ) : (
            <p className="tch-empty">{NO_ACTIVE_CYCLE}</p>
          )}
        </>
      ) : (
        <p className="tch-empty">School leads aren&apos;t paired.</p>
      )}

      {requests.length > 0 ? (
        <ul className="tch-logs pr-list">
          {requests.map((r) => {
            const iHost = r.host_id === meId;
            const partner = byId.get(iHost ? r.visitor_id : r.host_id);
            const askedBy =
              r.requested_by === meId ? "you" : r.requested_by ? fullName(byId.get(r.requested_by)) : null;
            return (
              <li key={r.id} className="tch-entry">
                <div className="tch-entry-head">
                  {r.domain ? <span className="tch-chip">{DOMAIN_LABEL[r.domain] ?? r.domain}</span> : null}
                  <span className="tch-entry-who">
                    {fullName(partner)} ·{" "}
                    {iHost ? "they visit your classroom" : "you visit their classroom"}
                    {r.strategic_tag ? ` · ${r.strategic_tag}` : ""}
                  </span>
                  <span className={`mono tch-entry-when pr-status pr-status-${r.status}`}>
                    {requestStatusLabel(r.status)}
                  </span>
                </div>
                <p className="pr-meta">
                  {r.cycle_id ? cycleName.get(r.cycle_id) ?? "A cycle" : "No cycle"}
                  {askedBy ? ` · asked by ${askedBy}` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
