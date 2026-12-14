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
