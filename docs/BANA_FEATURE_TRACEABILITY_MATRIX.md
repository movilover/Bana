# Feature Traceability Matrix

Status: **DONE** (implemented + evidence) · **PARTIAL** (implemented, runtime/emulator unverified or incomplete) · **NOT DONE** · **BLOCKED** (needs owner action) · "unit" = executed Node tests; "static" = executed offline file checks; "NOT TESTED" = nothing exercised it.

| # | Feature | Files | Evidence | Status |
|---|---|---|---|---|
| 1 | Eligibility engine (per-criterion toggles, thresholds incl. 0, AND/OR groups, unknown never passes, versioned) | `src/lib/monetizationRules.ts` (+admin, functions copies) | `monetization-rules.logic.test.mjs` 23 unit + drift guards | **DONE** (logic) |
| 2 | Admin Eligibility Rules UI + history | `AdminMonetizationRulesPanel.tsx`, `monetizationProgram.ts`; rules `monetizationRuleSets*` | typecheck + static rules; emulator test written, **not run** | **PARTIAL** |
| 3 | Server-authoritative eligibility counts | `functions/src/monetizationMetrics.ts`, `index.ts` | strict typecheck with stubs only; **never run** | **PARTIAL** (needs Blaze deploy + emulator) |
| 4 | Fail-closed monetization (OFF, 0% share, payout minimum unset) | `src/lib/monetization.ts`, `functions/src/index.ts` | static guard tests | **DONE** (code) |
| 5 | Ledger/wallet/withdrawal contract | `src/lib/creatorLedger.ts` | 15 unit | **DONE** (contract) |
| 6 | Server ledger writers (earnings cycle, adjustments, payout request/process) | `functions/src/index.ts` (original, now guarded) | not re-run | **PARTIAL / NOT TESTED** |
| 7 | No browser money writes | admin section edits | static guard test | **DONE** |
| 8 | Revenue sources config (all OFF) | `revenueSources.ts`, `AdminRevenueSourcesPanel.tsx`, `creatorLedger.ts` | unit + typecheck | **PARTIAL** (no producing integration; by design) |
| 9 | Post permalink + visibility decision | `PostDetailPage.tsx`, `postVisibility.ts`, rules `posts` | 8 unit; page NOT TESTED | **PARTIAL** |
| 10 | Admin "Load older" pagination (10 lists) | `AdminPage.tsx`, `adminPaging.ts`, `LoadMoreBar.tsx` | 4 unit; UI NOT TESTED | **PARTIAL** |
| 11 | Design tokens + AA contrast + focus/reduced-motion | `src/styles/bana-tokens.css` (+admin) | 6 static/unit incl. computed contrast | **DONE** (code) / visuals **NOT TESTED** |
| 12 | Story Highlights (create/add/remove/rename/reorder/cover/delete/display/viewer) | `storyHighlights.ts`, `storyHighlightsStore.ts`, `ProfileHighlights.tsx`, rules, `onHighlightWritten` | 11 unit + static rules; emulator test written | **PARTIAL — default OFF; activation BLOCKED** until rules/functions deployed and emulator-tested |
| 13 | Story TTL cleanup | `cleanupExpiredStories` (hourly, deletes ≤200 per run) | not run | **PARTIAL** (200/run cap; not verified at scale) |
| 14 | Story viewer list / replies | `StoryViewersSheet`, rules `storyViews`, `storyReplies` | not run | **PARTIAL / NOT TESTED**; privacy gap **S1** |
| 15 | Messenger participant authorization | Firestore rules (original) | emulator tests exist, not run; Node relay disabled by default | **PARTIAL** (relay membership **BLOCKED**) |
| 16 | Notifications anti-spoofing | rules `notifications`; server triggers | static rules + emulator test written | **PARTIAL** |
| 17 | Calling | `getWebRTCIceConfig`, `configureTurnMetadata`, `webrtcCalling.ts` | calling tests not runnable | **PARTIAL — STUN-only unless TURN configured; no reliability/E2EE claim** |
| 18 | Profile/follow/friend/block privacy | rules + `socialGraph.ts` | original emulator tests, not run | **PARTIAL / NOT TESTED** |
| 19 | Trusted counters (likes/comments/followers/reel views) | functions triggers `onLikeCreated`, `onCommentCreated`, `onFollowCreated`, … | not run | **PARTIAL** (exists; needs deploy/test) |
| 20 | Qualified views / watch time | `recordQualifiedContentView` (client-attested) | n/a | **PARTIAL — not verified; excluded from eligibility; earnings 0 unless enabled** |
| 21 | Admin RBAC / Super Admin / recovery | rules helpers, `assignAdminRole`, `syncAdminClaimsOnRoleWrite`, `docs/SUPER_ADMIN_RECOVERY.md` | static only | **PARTIAL** (S2, S3 open) |
| 22 | Share links honour base path | `shareUrl.ts` | 4 unit | **DONE** |
| 23 | Relay hardening | `relayGuard.ts`, `routes/messages.ts` (off by default) | 3 unit | **DONE** (disabled by default) |
| 24 | Duplicate-upload detection across sessions | — | — | **NOT DONE** |
| 25 | Global admin search + pending inbox | — | — | **NOT DONE** |
| 26 | Rules coverage of all app collections | `rules-static.logic.test.mjs` | 10 static | **DONE** |
| 27 | Browser/E2E/responsive/a11y | — | — | **NOT TESTED** |
