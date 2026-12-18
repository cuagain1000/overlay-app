# AGENTS.md — operating contract

## Product
AI answer overlay. Web: Next.js 16 app router in `web/`. Desktop: Tauri 2 in `desktop/`.
DB: Supabase. Payments: Stripe. Deploy: Cloudflare Workers.
Hosting and CI are free tier — never introduce a paid service or a paid dependency.

## Roadmap
See `docs/PLAN.md` for the active phase. Do not start work outside it.

## Hard rules
1. Every PR must pass `pnpm lint && pnpm typecheck && pnpm test`. Never bypass hooks or skip tests.
2. Every DB change is a NEW file in `supabase/migrations/NNNN_name.sql`. Never edit an applied migration.
3. Every API route has a Zod schema for its input and a test in `web/tests/api/`.
4. Never hardcode a secret. Read `process.env.X` and add `X=` to `.env.example`.
5. Never modify `desktop/src-tauri/src/overlay.rs` or `capture.rs` unless the issue carries the label `desktop-core`.
6. Keep each PR under 400 changed lines. Split larger work into a chain of issues.
7. No `TODO` in shipped code. Open a follow-up issue labelled `followup` instead.
8. Do not add a dependency without stating why in the PR body.
9. Never commit to `main` directly. Always a branch plus a PR.

## Definition of done — put in every PR body
- What changed, one paragraph.
- How it was tested; name the test file.
- A screenshot or 10-second screen recording of the running UI.
- The deploy URL, once a deploy exists.
