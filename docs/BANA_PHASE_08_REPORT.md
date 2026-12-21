# Phase 08 Report — Profiles, social graph

## Inspected
- Follow/unfollow use deterministic `userFollows/{follower}_{following}` IDs (idempotent); accept-request uses `writeBatch` (`socialGraph.ts`). Block logic referenced in 8 files.
- Counts: stored `followersCount` is maintained only by Cloud Functions; on Spark the app falls back to live `getCountFromServer` queries (`socialCounts.ts`). Phase 02 uses direct record counts for eligibility.
## NOT IMPLEMENTED
No profile/privacy code changes this run: privacy enforcement is a Firestore-rules concern (absent) and UI flows could not be exercised. `ProfilePage.tsx` (2,541 lines) split recommended in the blueprint.

## Tests
See `docs/BANA_FINAL_QA_MATRIX.md`. Stubbed typecheck: 0 new errors vs original. Browser/emulator tests: **NOT TESTED**.
