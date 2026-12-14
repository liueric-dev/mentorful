import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SiteHeader from "@/components/SiteHeader";
import { DOMAIN_LABEL } from "@/lib/domains";
import ReviewButtons from "./ReviewButtons";

export const dynamic = "force-dynamic";

export const metadata = { title: "Pairings" };

/**
 * The school lead's pairing requests (requirement C3): every pending request in
 * the school, any cycle, to approve or reject. Reads and writes run on the
 * SESSION client: pairings are readable by a school admin (011), names come from
 * faculty_directory (031), and "admin updates pairings" (019/031/040) decides who
 * may approve. Creating a pairing from scratch is not on this screen.
 */

type Person = { id: string; first_name: string | null; last_name: string | null; department: string | null };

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

function fullName(p: Person | undefined) {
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

  const [{ data: rows, error }, { data: peopleRows }, { data: cycleRows }] = await Promise.all([
    supabase
      .from("pairings")
      .select("id, host_id, visitor_id, requested_by, domain, strategic_tag, cycle_id, created_at")
      .eq("school_id", me.school_id)
      .eq("status", "pending")
      .order("created_at", { ascending: true }),
    supabase.from("faculty_directory").select("id, first_name, last_name, department"),
    supabase.from("cycles").select("id, name").eq("school_id", me.school_id),
  ]);

  const requests = (rows ?? []) as Request[];
  const people = new Map(((peopleRows ?? []) as Person[]).map((p) => [p.id, p]));
  const cycleName = new Map((cycleRows ?? []).map((c) => [c.id as string, c.name as string]));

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
      </main>
    </>
  );
}
