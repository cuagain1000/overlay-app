# Plan

Worked one day at a time. Each day is added here when it starts; only the active day is in scope.

- [x] Day 1: accounts, tooling, monorepo scaffold
- [x] Day 2: agent contract, CI and deploy workflows, site live
- [x] Day 3: database tables, Stripe, test purchase that issues a licence key
- [x] Day 4: answer service (`POST /api/answer`) that streams answers, counts 500 a day and saves their cost
- [x] Day 5: device activation and the desktop launcher

**Active:** none. Day 6 is added here when it starts.

## Log

- 2026-12-18: Day 2 finished. Site live, CI and Deploy green.
- 2026-12-18: Day 3 finished. A test purchase issued one licence key, a resent event changed nothing, and cancelling set the licence to canceled.
- 2026-12-18: Day 4 finished. Live answers to a question and a screenshot, first words in 0.5 to 1.3 seconds, each saved with its cost. Leaving early and the daily limit both behaved.
- 2026-12-18: Day 5 finished. Five computers activating at once on a 2-computer licence gave exactly 2 places. Answers now need a computer's own token. The Mac app activated with a real test key and stayed activated after a restart. Not tried on Windows yet.
