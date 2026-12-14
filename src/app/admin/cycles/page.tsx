import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SiteHeader from "@/components/SiteHeader";
import CycleForm from "./CycleForm";

export const dynamic = "force-dynamic";

export const metadata = { title: "Cycles" };

/**
 * The school lead's cycles (requirement C1): the school's cycles, newest first,
 * and a form to create one. Reads and writes run on the SESSION client, so the
 * cycles policies (009/011) scope this to the reader's school and decide who
 * may create.
 */

type Cycle = {
  id: string;
  name: string;
  starts_at: string | null;
  ends_at: string | null;
  strategic_priority: string | null;
  status: string | null;
};

/** `cycles` dates are Postgres `date`s; shown as written, never shifted by a time zone. */
function showDate(d: string | null) {
  if (!d) return "—";
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default async function AdminCyclesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/cycles");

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
          <h1>Cycles</h1>
          <p>Your profile isn’t attached to a school yet.</p>
        </main>
      </>
    );
  }

  const { data: rows, error } = await supabase
    .from("cycles")
    .select("id, name, starts_at, ends_at, strategic_priority, status")
    .eq("school_id", me.school_id)
    .order("starts_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });

  const cycles = (rows ?? []) as Cycle[];

  return (
    <>
      <SiteHeader />
      <main className="wrap adm">
        <header className="adm-head">
          <p className="mono adm-eyebrow">
            <Link href="/admin">Leadership dashboard</Link> / Cycles
          </p>
          <h1>Cycles</h1>
          <p className="adm-sub">
            A cycle is the stretch of weeks in which pairs visit and talk, around one strategic
            priority.
          </p>
        </header>

        <section className="adm-card">
          <div className="adm-card-head">
            <h2>Your school’s cycles</h2>
            <span className="mono adm-count">{cycles.length} in all</span>
          </div>

          {error ? (
            <p className="tch-error">Couldn’t load the cycles: {error.message}</p>
          ) : cycles.length === 0 ? (
            <p className="adm-lede">No cycles yet. Create the first one below.</p>
          ) : (
            <table className="cyc-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Starts</th>
                  <th>Ends</th>
                  <th>Strategic priority</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {cycles.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{showDate(c.starts_at)}</td>
                    <td>{showDate(c.ends_at)}</td>
                    <td>{c.strategic_priority ?? "—"}</td>
                    <td>
                      <span className="adm-status">{c.status ?? "—"}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="adm-card">
          <div className="adm-card-head">
            <h2>Create a cycle</h2>
          </div>
          <CycleForm />
        </section>
      </main>
    </>
  );
}
