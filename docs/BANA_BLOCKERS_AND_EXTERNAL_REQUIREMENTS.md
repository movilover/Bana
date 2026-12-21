> **SUPERSEDED.** Written before the original security bundle was supplied. Statements that firestore.rules / storage.rules / indexes / functions are absent are no longer true. Current status: `docs/BANA_BLOCKERS_AND_OWNER_ACTIONS.md`, `docs/BANA_FINAL_RELEASE_REPORT.md`.

# Blockers and External Requirements (remediation round)

Searched the whole filesystem and all supplied uploads for `BANA_SECURITY_FIREBASE_FILES.zip`: **not present**. Uploads received: the Master Execution Pack, the Remediation Pack, the update-prompt HTML, and the earlier source ZIP.

## Owner must supply / decide
| # | Requirement | Unblocks |
|---|---|---|
| 1 | **`BANA_SECURITY_FIREBASE_FILES.zip`** (or export from the real Firebase repo): `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `functions/`, `security/` | Rules emulator tests; privacy/visibility/block enforcement; notification spoof protection; Stories/Highlights visibility; admin role enforcement; Firestore-dependent items below |
| 2 | **Decision: trusted server.** (a) extend the existing Node `backend/` with `firebase-admin` + a service account you provision, or (b) approve Firebase Blaze + Cloud Functions. Not assumed. | Server-written earnings, payout reservation/payment, scheduled eligibility counts, qualified-view event ingestion, messenger participant verification, server-created notifications |
| 3 | Provider credentials (payment gateway, ad network, TURN/SFU) — only when a live integration is approved | Live payouts/ads/reliable calls |
| 4 | A networked machine with a browser: `npm ci` (root, `admin/`, `backend/`), then lint, build, Vitest DOM, Playwright/E2E | Official lint/build/DOM tests, E2E, mobile + Light/Dark visual QA, Highlights/Reels/Stories UI verification |
| 5 | Owner-approved Super Admin migration (custom claim set + verified login) before retiring the hard-coded bootstrap e-mail | SEC-03 |

## Why these cannot be done safely here
- Rules were not reconstructed from client code (explicit instruction; a wrong rule set can open data or lock users out).
- This sandbox has no network and no browser, so nothing can be installed, built, or rendered; every UI statement below is code-level only.
- The existing backend cannot read Firestore (no Admin SDK, no participants table in the Supabase migrations), so participant checks and server-side ledger writers cannot exist yet.


## Round 2 re-check
- `BANA_SECURITY_FIREBASE_FILES.zip`: searched again across the filesystem and uploads — **absent**. The uploaded `BANA_Checkpoint_2_Next_Remediation.zip` contained only a prompt and README.
- `REMEDIATION_CHANGES.md` / `SECURITY_RULES_REPORT.md` claim rule changes that cannot be verified without the original files.
- Enabling `enableStoryHighlights` additionally requires the `storyHighlights` rules (proposal in `proposed_server/firestore.rules.monetization.proposed`) to be merged and emulator-tested.
- Still needed from the owner: the security bundle; the trusted-server decision (extend Node backend with Firebase Admin **or** approve Blaze + Cloud Functions); a machine with network + browser for `npm ci`, lint, build, DOM/E2E and emulator tests.
