import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SiteHeader from "@/components/SiteHeader";
import { isRosterRole, rosterErrorMessage } from "@/lib/roster";
import AddTeacherForm from "./AddTeacherForm";
import RoleControl from "./RoleControl";

export const dynamic = "force-dynamic";

export const metadata = { title: "People" };

/**
 * The school lead's roster (requirements A4, A10): everyone in the school, a
 * form to add a teacher, and a role control per row. Everything runs on the
 * SESSION client through script 033's functions (school_roster, add_to_roster,
 * set_member_role), which check that the caller is a lead of this school.
 * profiles itself stays own-row only (031); school_roster() is how the lead
 * sees emails.
 *
 * No email is sent: the lead passes on the sign-in address, and the teacher's
 * first sign-in claims the row (claim_my_profile(), 032).
 */

type Member = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  department: string | null;
  role: string | null;
  is_demo: boolean;
  signed_in: boolean;
};

function fullName(m: Member) {
  return [m.first_name, m.last_name].filter(Boolean).join(" ") || "—";
}

export default async function AdminPeoplePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/people");

  const { data: me } = await supabase
    .from("profiles")
    .select("id, school_id, role")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (me?.role !== "admin") redirect("/dashboard?notice=admin-only");

  if (!me.school_id) {
    return (
      <>
        <SiteHeader />
        <main className="wrap adm-denied">
          <h1>People</h1>
          <p>Your profile isn’t attached to a school yet.</p>
        </main>
      </>
    );
  }

  const { data: rows, error } = await supabase.rpc("school_roster");
  const members = (rows ?? []) as Member[];
  const signedIn = members.filter((m) => m.signed_in).length;

  return (
    <>
      <SiteHeader />
      <main className="wrap adm">
        <header className="adm-head">
          <p className="mono adm-eyebrow">
            <Link href="/admin">Leadership dashboard</Link> / People
          </p>
          <h1>People</h1>
          <p className="adm-sub">
            Everyone on your school’s roster. A teacher you add signs in at the login page with the
            email you enter here, and their account is linked to this row.
          </p>
        </header>

        <section className="adm-card">
          <div className="adm-card-head">
            <h2>Add a teacher</h2>
          </div>
          <p className="adm-lede">
            Mentorful doesn’t send an email. Once they’re added, pass on the sign-in message yourself.
          </p>
          <AddTeacherForm />
        </section>

        <section className="adm-card">
          <div className="adm-card-head">
            <h2>Your school’s roster</h2>
            {error ? null : (
              <span className="mono adm-count">
                {members.length} in all · {signedIn} signed in
              </span>
            )}
          </div>

          {error ? (
            <p className="tch-error">Couldn’t load the roster: {rosterErrorMessage(error)}</p>
          ) : members.length === 0 ? (
            <p className="adm-lede">Nobody is on the roster yet.</p>
          ) : (
            <table className="cyc-table ppl-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Department</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Signed in</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id}>
                    <td>{fullName(m)}</td>
                    <td>{m.department ?? "—"}</td>
                    <td className="ppl-email">{m.email ?? "—"}</td>
                    <td>
                      {m.id === me.id ? (
                        <span>
                          {m.role} <span className="ppl-you">(you)</span>
                        </span>
                      ) : isRosterRole(m.role) ? (
                        <RoleControl profileId={m.id} role={m.role} name={fullName(m)} />
                      ) : (
                        <span>{m.role ?? "—"}</span>
                      )}
                    </td>
                    <td>{m.signed_in ? "signed in" : "not yet"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </>
  );
}
