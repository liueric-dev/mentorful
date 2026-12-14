import { createClient } from "@/lib/supabase/server";
import { DEMO_ACCOUNTS, demoBannerText, demoRoleFromClaims, otherDemoRole } from "@/lib/demo";
import { leaveDemo, startDemo } from "@/app/demo/actions";

/**
 * Shown on every page while the visitor is signed in to a demo account (M3).
 *
 * Rendered from the root layout. getClaims() verifies the session's JWT, locally
 * when the project signs with asymmetric keys, and the demo role is read from
 * app_metadata, which a user cannot set on their own account. The names come
 * from src/lib/demo.ts rather than the profile row, so a visitor who renames the
 * demo profile does not change what the next visitor's banner says.
 */
export default async function DemoBanner() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const role = demoRoleFromClaims(data?.claims);
  if (!role) return null;

  const other = otherDemoRole(role);

  return (
    <div className="demo-banner" role="region" aria-label="Demo mode">
      <p className="demo-banner__text">
        <span className="mono demo-banner__tag">Demo</span>
        {demoBannerText(role)}. Simulated data, not a real school.
      </p>
      <div className="demo-banner__actions">
        <form action={startDemo}>
          <input type="hidden" name="role" value={other} />
          <button type="submit" className="demo-banner__btn">
            Switch to {DEMO_ACCOUNTS[other].roleLabel}
          </button>
        </form>
        <form action={leaveDemo}>
          <button type="submit" className="demo-banner__btn demo-banner__btn--quiet">
            Leave demo
          </button>
        </form>
      </div>
    </div>
  );
}
