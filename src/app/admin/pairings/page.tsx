import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SiteHeader from "@/components/SiteHeader";
import { ARCHETYPE_LABEL, DOMAIN_LABEL, domainsForTags } from "@/lib/domains";
import { cycleDateRange } from "@/lib/cycles";
import { cyclePhase, leadToday } from "@/lib/cycle-phase";
import ReviewButtons from "./ReviewButtons";

export const dynamic = "force-dynamic";

export const metadata = { title: "Pairings" };

/**
 * The school lead's pairing requests (requirement C3): every pending request in
 * the school, any cycle, to approve or reject. Reads and writes run on the
 * SESSION client: pairings are readable by a school admin (011), names come from
 * faculty_directory (031), and "admin updates pairings" (019/031/040) decides who
 * may approve. Creating a pairing from scratch is not on this screen.
 *
 * Below the requests, where the lead plans (task 47, moved from /admin): the pairs of the cycle being planned
 * from (the running cycle, else the next one, else the latest ended; src/lib/cycle-phase.ts, the demo's date is
 * DEMO_TODAY) and the teachers in no approved pairing of any cycle, which /admin's tile 1 counts.
 */

type Person = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  department: string | null;
  role: string | null;
  archetype_id: string | null;
  strength_tags: unknown;
};

type Approved = { id: string; cycle_id: string | null; host_id: string; visitor_id: string; domain: string | null };

type CycleRow = { id: string; name: string; status: string | null; starts_at: string | null; ends_at: string | null };

type Request = {
  id: string;
  host_id: string;
  visitor_id: string;
  requested_by: string | null;
  domain: string | null;
  strategic_tag: string | null;
  cycle_id: string | null;
  created_at: string | null;
};

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function fullName(p: Pick<Person, "first_name" | "last_name"> | undefined) {
  if (!p) return "Unknown";
  return [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || "Unnamed";
}

export default async function AdminPairingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/pairings");

  const { data: me } = await supabase
    .from("profiles")
    .select("school_id, role")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (me?.role !== "admin") redirect("/dashboard?notice=admin-only");

  if (!me.school_id) {
    return (
      <>
        <SiteHeader />
        <main className="wrap adm-denied">
          <h1>Pairings</h1>
          <p>Your profile isn’t attached to a school yet.</p>
        </main>
      </>
    );
  }

  const [{ data: rows, error }, { data: peopleRows }, { data: cycleRows }, { data: approvedRows, error: approvedError }] =
    await Promise.all([
      supabase
        .from("pairings")
        .select("id, host_id, visitor_id, requested_by, domain, strategic_tag, cycle_id, created_at")
        .eq("school_id", me.school_id)
        .eq("status", "pending")
        .order("created_at", { ascending: true }),
      supabase
        .from("faculty_directory")
        .select("id, first_name, last_name, department, role, archetype_id, strength_tags"),
      supabase.from("cycles").select("id, name, status, starts_at, ends_at").eq("school_id", me.school_id),
      supabase
        .from("pairings")
        .select("id, cycle_id, host_id, visitor_id, domain")
        .eq("school_id", me.school_id)
        .eq("status", "approved"),
    ]);

  const requests = (rows ?? []) as Request[];
  const directory = (peopleRows ?? []) as Person[];
  const people = new Map(directory.map((p) => [p.id, p]));
  const cycles = (cycleRows ?? []) as CycleRow[];
  const cycleName = new Map(cycles.map((c) => [c.id, c.name]));

  const approved = (approvedRows ?? []) as Approved[];
  const planCycle = cyclePhase(cycles, leadToday(me.school_id, new Date())).pairsCycle;
  const cyclePairs = planCycle
    ? approved
        .filter((p) => p.cycle_id === planCycle.id)
        .sort(
          (a, b) =>
            byName(people.get(a.host_id)?.department ?? "", people.get(b.host_id)?.department ?? "") ||
            byName(fullName(people.get(a.host_id)), fullName(people.get(b.host_id))),
        )
    : [];
  const paired = new Set(approved.flatMap((p) => [p.host_id, p.visitor_id]));
  const unpaired = directory
    .filter((p) => p.role === "teacher" && !paired.has(p.id))
    .sort(
      (a, b) =>
        byName(a.department ?? "\uffff", b.department ?? "\uffff") ||
        byName(a.last_name ?? "", b.last_name ?? "") ||
        byName(a.first_name ?? "", b.first_name ?? ""),
    );

  return (
    <>
      <SiteHeader />
      <main className="wrap adm">
        <header className="adm-head">
          <p className="mono adm-eyebrow">
            <Link href="/admin">Leadership dashboard</Link> / Pairings
          </p>
          <h1>Pairings</h1>
          <p className="adm-sub">
            Teachers ask to pair with a colleague. A request waits here until you approve it; then
            both teachers see it.
          </p>
        </header>

        <section className="adm-card">
          <div className="adm-card-head">
            <h2>Waiting for you</h2>
            <span className="mono adm-count">{requests.length} pending</span>
          </div>

          {error ? (
            <p className="tch-error">Couldn’t load the requests: {error.message}</p>
          ) : requests.length === 0 ? (
            <p className="adm-lede">No requests are waiting.</p>
          ) : (
            <table className="cyc-table pr-table">
              <thead>
                <tr>
                  <th>Host (observed)</th>
                  <th>Visitor (observes)</th>
                  <th>Domain</th>
                  <th>Strategic tag</th>
                  <th>Cycle</th>
                  <th>Asked by</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => {
                  const host = people.get(r.host_id);
                  const visitor = people.get(r.visitor_id);
                  return (
                    <tr key={r.id}>
                      <td>
                        {fullName(host)}
                        {host?.department ? <em className="pr-dept">{host.department}</em> : null}
                      </td>
                      <td>
                        {fullName(visitor)}
                        {visitor?.department ? <em className="pr-dept">{visitor.department}</em> : null}
                      </td>
                      <td>{r.domain ? DOMAIN_LABEL[r.domain] ?? r.domain : "—"}</td>
                      <td>{r.strategic_tag ?? "—"}</td>
                      <td>{r.cycle_id ? cycleName.get(r.cycle_id) ?? "—" : "—"}</td>
                      <td>{r.requested_by ? fullName(people.get(r.requested_by)) : "—"}</td>
                      <td>
                        <ReviewButtons pairingId={r.id} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <section className="adm-card">
          <div className="adm-card-head">
            <h2>{planCycle ? `Pairs in ${planCycle.name}` : "Pairs"}</h2>
            <span className="mono adm-count">
              {planCycle ? `${cyclePairs.length} approved` : "no cycle"}
            </span>
          </div>
          {planCycle ? <p className="adm-lede">{cycleDateRange(planCycle.starts_at, planCycle.ends_at)}</p> : null}
          {approvedError ? (
            <p className="tch-error">Couldn’t load the pairs: {approvedError.message}</p>
          ) : !planCycle ? (
            <p className="adm-lede">
              No cycle yet. <Link href="/admin/cycles">Create one</Link>, then approve requests here.
            </p>
          ) : cyclePairs.length === 0 ? (
            <p className="adm-lede">No pairs approved in this cycle yet.</p>
          ) : (
            <ul className="adm-pairs">
              {cyclePairs.map((p) => {
                const host = people.get(p.host_id);
                const visitor = people.get(p.visitor_id);
                const shared =
                  host && visitor
                    ? domainsForTags(host.strength_tags).filter((d) => domainsForTags(visitor.strength_tags).includes(d))
                    : [];
                const ha = host?.archetype_id ? ARCHETYPE_LABEL[host.archetype_id] : null;
                const va = visitor?.archetype_id ? ARCHETYPE_LABEL[visitor.archetype_id] : null;
                return (
                  <li key={p.id} className="adm-pair">
                    <div className="adm-pair-people">
                      <span>
                        <b>{fullName(host)}</b>
                        <em>{host?.department}</em>
                      </span>
                      <span className="adm-pair-amp">hosts</span>
                      <span>
                        <b>{fullName(visitor)}</b>
                        <em>{visitor?.department}</em>
                      </span>
                    </div>
                    <div className="adm-pair-meta">
                      {p.domain ? <span className="adm-chip">{DOMAIN_LABEL[p.domain] ?? p.domain}</span> : null}
                      {shared.length > 0 ? (
                        <span className="adm-why">both strong in {shared.map((d) => DOMAIN_LABEL[d]).join(" and ")}</span>
                      ) : null}
                      {ha && va && ha !== va ? (
                        <span className="adm-why adm-why-dim">
                          {ha} · {va}
                        </span>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="adm-card">
          <div className="adm-card-head">
            <h2>Not in any pairing yet</h2>
            <span className="mono adm-count">{approvedError ? "—" : `${unpaired.length} teachers`}</span>
          </div>
          {approvedError ? null : unpaired.length === 0 ? (
            <p className="adm-lede">Every teacher has been in at least one approved pairing.</p>
          ) : (
            <>
              <p className="adm-lede">Teachers in no approved pairing of any cycle: a place to start when you plan.</p>
              <ul className="pr-unpaired">
                {unpaired.map((t) => (
                  <li key={t.id}>
                    {fullName(t)}
                    <em className="pr-dept">{t.department ?? "No department"}</em>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </main>
    </>
  );
}
