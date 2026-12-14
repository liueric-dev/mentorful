# Task 02: sessions refresh (proxy)

Requirement: O7. Lane F, session 1. No database script.

## Why

There is no Next.js proxy (Next 16's name for middleware). Server components can't write cookies, so
`src/lib/supabase/server.ts` swallows the `setAll` error ("middleware will refresh the session"), but no middleware exists.
When the hour-long access token expires, the refreshed tokens are never saved, and the session can drop. This affects
magic-link users and demo visitors alike.

## What to build

1. **`src/proxy.ts`**, following the `@supabase/ssr` pattern for Next.js: build a server client over the request's and
   response's cookies, call `supabase.auth.getClaims()` (or `getUser()`) so an expired token is refreshed, and return the
   response with the new cookies on it. Check the Next 16 proxy docs in `node_modules/next/dist/docs/` for the file name
   and export.
2. **Matcher.** Skip static assets (`_next/static`, `_next/image`, `icon.png`, image files) and `/api/cron/*`, which
   authenticates with `CRON_SECRET`, not a session.
3. **No redirects in the proxy.** Pages keep doing their own sign-in checks. The proxy only keeps the session fresh.
4. Update the comment in `src/lib/supabase/server.ts` so it names the proxy.

## Not in this task

- Moving any page's auth check into the proxy.
- Changing Supabase's token lifetime or any dashboard setting.

## Done when

- A request carrying an expired access token and a valid refresh token gets fresh session cookies in its response. One
  way to test it locally: sign in, then edit the auth cookie's stored session so `expires_at` is in the past, and load
  a page. The response should set new cookies, and the page should still show you signed in.
- Demo sign-in, "Switch to", "Leave demo", magic-link sign-in and `/api/cron/reset-demo` (with and without the secret)
  behave as before.
- `npm run build` lists the proxy.
- `docs/REQUIREMENTS.md`: O7 Built.
