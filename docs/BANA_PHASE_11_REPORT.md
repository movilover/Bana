# Phase 11 Report — Notifications, search, communities

## Inspected (no code change)
- Notifications are **written by the acting client** into other users' inboxes (`socialGraph.createSocialNotification`, `PostCard`, communities, marketplace…): spoofing/spam is prevented only by Firestore rules, which are absent (SEC-04) → **BLOCKED / NOT VERIFIED**. `NotificationsPage` only follows same-origin paths (good).
- Search queries are restricted to `status=='published'` + `visibility=='public'` posts and active public communities (`SearchPopup.tsx`); no e-mail/phone fields queried in the inspected lines. User-directory search privacy depends on rules (**NOT VERIFIED**).
- Communities: existing module untouched; no unrelated modules were added.

## Tests
See `docs/BANA_FINAL_QA_MATRIX.md`. Stubbed typecheck: 0 new errors vs original. Browser/emulator tests: **NOT TESTED**.
