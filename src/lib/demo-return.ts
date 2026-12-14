/**
 * Where a failed demo sign-in sends the visitor (requirement M6).
 *
 * The "Try as" buttons are on two pages, the landing page and /login, and each
 * form says which in a `from` field. On failure the visitor goes back to that page
 * with the notice (?demo=unavailable) and, when the form carried one, the same
 * `next`, so pressing "Try as" again still lands where they were going.
 *
 * Both fields come from the request, so neither is trusted: `from` picks between
 * the two known pages (anything else is the landing page), and `next` is kept only
 * if safeNextPath (A6) would keep it; startDemo checks it again on success.
 */
import { safeNextPath } from "./safe-next.ts";

export const DEMO_ORIGIN_PAGES = { landing: "/", login: "/login" } as const;
export type DemoOriginPage = keyof typeof DEMO_ORIGIN_PAGES;

/** The notice both pages show for ?demo=unavailable. */
export const DEMO_UNAVAILABLE_NOTICE = "The demo couldn't start just now. Try again in a minute.";

export function demoUnavailablePath(from: unknown, next: unknown): string {
  const page = from === "login" ? DEMO_ORIGIN_PAGES.login : DEMO_ORIGIN_PAGES.landing;
  const params = new URLSearchParams({ demo: "unavailable" });
  const safe = safeNextPath(next, "");
  if (safe) params.set("next", safe);
  return `${page}?${params.toString()}`;
}
