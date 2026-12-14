# Task 01: "Try as" on the sign-in page

Requirements: O8 (the demo is gated like the real copy), M5 (a signed-out visitor is one click from back in). Lane F,
session 1. No database script.

## Why

Signed-in pages send signed-out visitors to `/login`, and soon `/report` will too (task 04). On the demo, `/login` has to
offer the same two "Try as" buttons as the landing page, and bring the visitor back to the page they asked for. That way
a direct link, or a visitor signed out by someone else (M5), costs one click.

## What to build

1. **One shared component for the two buttons.** The landing page (`src/app/page.tsx`) has the two `startDemo` forms
   inline. Move them into a component (for example `src/components/DemoTryButtons.tsx`) with an optional `next`, and use it
   on the landing page and on `/login`. Same labels, same look.
2. **`/login` shows the buttons**, near the email form, with a line that makes clear they open a demo school with
   simulated data. `/login` is a client component: read `next` from the URL there and pass it to the buttons.
3. **`startDemo` honours `next`.** `src/app/demo/actions.ts` reads an optional `next` form field, passes it through
   `safeNext` (`src/lib/safe-next.ts`, A6) and redirects there. With no valid `next` it keeps redirecting to the
   account's `landing`. The role check stays as it is.
4. **Gated pages say where the visitor was going.** `/dashboard`, `/admin` and `/admin/map` redirect signed-out visitors
   to `/login?next=<their path>` instead of bare `/login`. These are one-line changes in files other lanes own (see the
   README).
5. **The emailed link returns there too.** On `/login`, `emailRedirectTo` carries the same `next` to `/auth/callback`,
   which already validates it with `safeNext`.

## Not in this task

- The setting that hides demo features in a real school's copy (O8). There is only the demo copy today.
- Gating `/report`. That's task 04.
- Any change to `leaveDemo` or the banner.

## Done when

- Signed out, opening `/admin/map` lands on `/login?next=/admin/map`; "Try as school lead" lands on `/admin/map`.
- `next=https://evil.example`, `next=//evil.example` and `next=@evil.example` fall back to the account's landing page.
- The landing page's buttons still work and look the same.
- Tests cover the `next` handling in `startDemo` (or a helper it calls). `safe-next.test.ts` still passes.
- `docs/REQUIREMENTS.md`: note in O8's and M5's Status that the `/login` buttons are built.
