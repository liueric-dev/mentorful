# Mentorful

A web app for schools where teachers pair up across departments and coach each other. A short anonymous survey, the
**Culture Scan**, shows the school lead whether the staff is getting stronger together, without letting leadership read a
teacher's private notes or single anyone out.

- **Teachers** see their co-mentors, keep a conversation journal (vision, strengths, more often, less often, support needed),
  and take the Culture Scan.
- **School leads** see a leadership dashboard, a faculty map of who works with whom, and a six-slide Culture Scan report with
  PNG and PDF export.
- **Privacy is enforced in the database** with row-level security: an admin reads zero rows of teachers' conversation logs
  and survey answers, and sees counts instead.

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Supabase (Postgres, row-level security, emailed-link sign-in),
d3-force for the faculty map.

## Getting started

1. Set up a Supabase project from the seed database: [`docs/SETUP.md`](docs/SETUP.md).
2. Run the app:

   ```bash
   cd apps/web
   npm install
   npm run dev
   ```

## Docs

| | |
|---|---|
| [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md) | Everything the product should do, and what is built in this repo |
| [`docs/SETUP.md`](docs/SETUP.md) | Your own Supabase project, sign-in, environment variables, first account |
| [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) | The original Phase 1 product spec |
| [`docs/ACCEPTANCE_TESTS.md`](docs/ACCEPTANCE_TESTS.md) | The original Phase 1 acceptance tests |
| [`apps/web/CLAUDE.md`](apps/web/CLAUDE.md) | The original author's build notes: database history, the survey instrument, the report math |

## Credits

Mentorful was designed and first built by Nicholas Kurian (the history up to `a535ff4`). This repository continues it
independently.
