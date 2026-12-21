# Blockers and Owner Actions

## What changed vs. last round
The **original security bundle was supplied and merged** (rules, indexes, Cloud Functions source, tests). The prior blocker "rules absent" is resolved for *source*; **verification** is still blocked.

## Owner actions required (in order)
1. **Run the real test suites on a networked machine (PC/CI):** `npm ci`, `npm --prefix admin ci`, `npm --prefix backend ci`, `npm --prefix functions ci`, `npm run test:rules:install`, then `npm run lint`, `npm run build`, `npm run test:verification`, `npm run test:providers`, `npm run test:storage`, `npm run test:backend`, `npm run test:ui:dom`, `npm run test:admin:dom`, and **`npm run test:rules`** (needs `firebase-tools` + Java). Send me the output; failures in the new rules tests (`round3.rules.test.mjs`) are most likely.
2. **Decide the trusted server:** the Cloud Functions code already exists (`functions/`). Deploying it needs **Firebase Blaze** (paid) — approve it explicitly, **or** tell me to port the needed pieces to the Node backend with `firebase-admin` + a service-account secret you provision. Until then: monetization OFF, payouts disabled, Highlights audience stays owner-only, trusted counters not running.
3. **Stories privacy (S1):** approve the client query redesign + rule tightening, then verify in the emulator.
4. **Bootstrap Super Admin retirement (S2):** create `adminRoles/<your uid>` (super_admin) + custom claim, verify login, then set `adminBootstrap/state.disabled = true`. Never before.
5. Decide on S3/S4/S5 (rule tightening of `isAdmin()`, staff money writes, public `adminSettings`).
6. Provide credentials only when a live feature is chosen: payment gateway, ad network, **TURN/SFU** (for reliable calls). None are invented or stored.
7. Browser QA on real devices (Android width, tablet, desktop; Light/Dark; keyboard/screen reader).

## Still blocked / not done
Emulator verification of every rule; browser E2E; production deploy (not performed); duplicate-upload detection; global admin search/inbox; story-viewer/profile privacy proof; calling reliability; any live payments/ads.
