/**
 * Where to send someone after sign-in (requirement A6).
 *
 * `next` comes from the URL, so anyone can set it. Joining it onto the site's
 * address as text is not safe: "@evil.example" makes the address read as a user
 * name on evil.example, and "//evil.example" or "/\evil.example" are read by
 * browsers as another host. So the value is resolved as a URL against the site
 * and kept only if it stays on the same origin. Anything else falls back.
 *
 * Returns a path (with its query and hash), never a full URL.
 */
export function safeNext(next: string | null | undefined, origin: string, fallback = "/dashboard"): string {
  if (!next || !next.startsWith("/")) return fallback;

  let url: URL;
  try {
    url = new URL(next, origin);
  } catch {
    return fallback;
  }
  if (url.origin !== new URL(origin).origin) return fallback;

  return url.pathname + url.search + url.hash;
}

/**
 * safeNext for a value that arrives without the request's origin, such as a
 * form field read in a server action (O8: "Try as" on /login returns the visitor
 * to the page they asked for).
 *
 * Only a path ever comes back, so any fixed origin does: a value stays on it
 * exactly when it would stay on the real one. A non-string (a File, or no field
 * at all) falls back.
 */
const PLACEHOLDER_ORIGIN = "https://placeholder.invalid";

export function safeNextPath(next: unknown, fallback: string): string {
  return safeNext(typeof next === "string" ? next : null, PLACEHOLDER_ORIGIN, fallback);
}
