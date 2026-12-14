import { startDemo } from "@/app/demo/actions";
import type { DemoOriginPage } from "@/lib/demo-return";

/**
 * The two "Try as" buttons (M1), shared by the landing page and /login (O8, M5).
 *
 * `next` is where to go once signed in, passed straight through as a form field.
 * startDemo checks it with safeNext (A6) and falls back to the account's landing
 * page, so nothing here needs to trust it.
 *
 * `from` says which page the buttons are on, so a failed sign-in comes back to it
 * with the notice and the same `next` (M6).
 *
 * No hooks, so it renders from a server page (the landing page) and from a client
 * one (/login) alike.
 */
export default function DemoTryButtons({
  from,
  next,
}: {
  from: DemoOriginPage;
  next?: string | null;
}) {
  return (
    <div className="demo-try">
      <form action={startDemo}>
        <input type="hidden" name="role" value="lead" />
        <input type="hidden" name="from" value={from} />
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <button type="submit" className="btn">
          Try as school lead
        </button>
      </form>
      <form action={startDemo}>
        <input type="hidden" name="role" value="teacher" />
        <input type="hidden" name="from" value={from} />
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <button type="submit" className="btn btn-ghost">
          Try as teacher
        </button>
      </form>
    </div>
  );
}
