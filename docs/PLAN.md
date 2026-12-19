# Plan

Worked one day at a time. Each day is added here when it starts; only the active day is in scope.

- [x] Day 1: accounts, tooling, monorepo scaffold
- [x] Day 2: agent contract, CI and deploy workflows, site live
- [x] Day 3: database tables, Stripe, test purchase that issues a licence key
- [ ] Day 4: answer service (`POST /api/answer`)

**Active:** Day 4. A licence key plus a question or screenshot goes in, the answer streams back, and
each request is counted against 500 a day with its time, tokens and cost. Devices come on Day 5.

## Log

- 2026-12-18: Day 2 finished. Site live, CI and Deploy green.
- 2026-12-18: Day 3 finished. A test purchase issued one licence key, a resent event changed nothing, and cancelling set the licence to canceled.
