# Phase 06 Report — Stories and Highlights

## Inspected (no code change)
- Expiry is evaluated **client-side** from `expiresAt` (`StoryCarousel.tsx` ~L152, L179); public stories are fetched with `where('visibility','==','public')`. A storage test (executed, PASS) confirms 24h expiry hides the public story while `storyBackups` retains an archive.
- Admin Content has a **Stories** tab (remove/restore/delete), 40-row cap (ADM-01).
- Phase 02 counts Stories per policy (`countExpiredStories`, default true) so expired Stories still count as *posted*.
## NOT IMPLEMENTED / NOT VERIFIED
Highlight management, reply/reaction flows, friends/followers-only visibility enforcement (depends on Firestore rules, absent), viewer lists. **NOT TESTED** (no browser, no rules).

## Tests
See `docs/BANA_FINAL_QA_MATRIX.md`. Stubbed typecheck: 0 new errors vs original. Browser/emulator tests: **NOT TESTED**.
