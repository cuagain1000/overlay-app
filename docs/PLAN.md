# Plan

Worked one day at a time. Each day is added here when it starts; only the active day is in scope.

- [x] Day 1: accounts, tooling, monorepo scaffold
- [x] Day 2: agent contract, CI and deploy workflows, site live
- [x] Day 3: database tables, Stripe, test purchase that issues a licence key
- [x] Day 4: answer service (`POST /api/answer`) that streams answers, counts 500 a day and saves their cost
- [ ] Day 5: device activation and the desktop launcher

**Active:** Day 5. A licence key activates up to 2 computers, each gets its own token for answers, and the
desktop app holds that token, sits in the tray and can free its place again.

## Log

- 2026-12-18: Day 2 finished. Site live, CI and Deploy green.
- 2026-12-18: Day 3 finished. A test purchase issued one licence key, a resent event changed nothing, and cancelling set the licence to canceled.
- 2026-12-18: Day 4 finished. Live answers to a question and a screenshot, first words in 0.5 to 1.3 seconds, each saved with its cost. Leaving early and the daily limit both behaved.
