# Task 27: self-hosted fonts

Requirement: O11 (builds never depend on Google Fonts' answer). Lane F, session 1. No script.

## Why

`next/font/google` under Turbopack fails whenever Google answers with `/l/font?kit=…` URLs; it failed about 1 build in
3 on 2026-12-13, including a Vercel deploy.

## What to build

- Lora, Public Sans and JetBrains Mono as woff2 files in the repo (`src/app/fonts/`), from the fonts' official
  releases or the `@fontsource` packages' files (copied, not imported at runtime). Only the weights and styles
  `src/app/layout.tsx` uses today (variable files where they exist). Each font's OFL licence file sits beside it.
- `layout.tsx`: `next/font/local` with the same CSS variables (`--font-serif`, `--font-sans`, `--font-mono`),
  `display` and fallbacks, so no CSS changes.
- Nothing imports `next/font/google` afterwards.

## Done when

- `grep -rn "next/font/google" src` finds nothing; two `rm -rf .next && npm run build` runs pass.
- In the browser: `/`, `/login`, `/dashboard` and `/report` look as before (screenshots before and after), and the
  network panel shows no request to `fonts.googleapis.com` or `fonts.gstatic.com`.
- `docs/REQUIREMENTS.md`: O11 Built.
