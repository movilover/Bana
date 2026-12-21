# Changelog


## [Unreleased] — Master Execution Pack

### Phase 01 — Audit re-verification
- Docs only: `docs/BANA_AUDIT_VERIFICATION_REPORT.md`, `docs/BANA_PHASE_01_REPORT.md`, `docs/BANA_BLOCKER_MANIFEST.md`.

### Phase 02 — Admin-configurable monetization eligibility
- Added `src/lib/monetizationRules.ts` (pure engine: per-criterion enable/threshold, AND/OR groups, three-valued logic, validation, legacy migration, content-counting policy) + identical copies in `admin/src/lib/` and `proposed_server/functions/src/`.
- Added `src/lib/monetizationProgram.ts` (fail-closed load, atomic versioned publish with history, record-based metric collection).
- Added admin tab **Eligibility Rules** (`AdminMonetizationRulesPanel.tsx`): edit rules, groups, reason-required publish, check a member from records, history.
- Creator Studio shows admin-defined requirements with progress; revenue-share text appears only when an admin enabled it.
- Changed defaults to fail closed: program OFF, no revenue share %, no payout minimum/methods, no 1,000-follower text (`DEFAULT_MONETIZATION_POLICY`).
- Fixed: policy history is now written in the same transaction as the policy (MON-07); removed hidden clamps (`max(100,…||1000)`, share `||55`, payout `||10`) in the admin policy form (MON-03); payout methods no longer lower-cased (MON-08); approving/restoring an application requires a reviewer note; applicant "followers" now labelled as claimed.
- Added `revenueShareEnabled?: boolean` to `MonetizationPolicy` (optional, backward compatible).
- Added `proposed_server/` (UNVERIFIED rules fragment + evaluator).
- Tests: `tests/verification/monetization-rules.logic.test.mjs` (23 tests) added to `test:verification`.

### Phase 03 — Ledger, wallet, withdrawals, revenue sources
- Added `src/lib/creatorLedger.ts` (revenue sources default OFF; integer money; append-only ledger contract; derived wallet; payout validation + state machine; reconciliation) and `src/lib/revenueSources.ts` + admin **Revenue Sources** tab.
- Security: removed browser fallbacks that wrote earnings, ad-deposit credits and marketplace payment/refund state (MON-01); application-review fallback is now one atomic batch.
- Creator Studio: Request Payout disabled until an admin configures a minimum payout and methods.
- Tests: `tests/verification/creator-ledger.logic.test.mjs` (15).

### Phases 04–11
- Fixed share links on sub-path deployments (`src/lib/shareUrl.ts`; Reels + ShareToMessenger).
- Backend: `backend/src/services/relayGuard.ts` bounds `/api/messages/relay` recipients/type (membership check BLOCKED).
- Admin: old pending creator applications and payout requests are always loaded (ADM-01 partial).
- Phases 06, 08, 10, 11: inspected; no code changes (see phase reports for reasons/blockers).

### Remediation round
- Added `/post/:postId` permalink (`PostDetailPage`, `postVisibility.ts`); reaction notifications and message shares link to it.
- Admin: "Load older" cursor pagination for Members, Posts, Creator applications, Reports, Audit entries (`adminPaging.ts`, `LoadMoreBar`).
- Docs: `BANA_BLOCKERS_AND_EXTERNAL_REQUIREMENTS.md`, `BANA_REMEDIATION_ROUND_REPORT.md`.

### Remediation round 2
- Design system: `src/styles/bana-tokens.css` (+ identical admin copy) with AA-checked tokens, global focus ring and reduced-motion; 84 components migrated from hard-coded colors; contrast test.
- Story Highlights (flag `enableStoryHighlights`, OFF by default): `storyHighlights.ts`, `storyHighlightsStore.ts`, `ProfileHighlights.tsx`, admin toggle, proposed rules.
- Admin: "Load older" for reels, stories, comments, ad campaigns, payout requests (in addition to earlier lists).

### Final execution pack (security merge)
- Merged the original security bundle: `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `functions/`, `security/`, `tests/security/` + scripts/workflow; merged `firebase.json`.
- Rules: + `commentDislikes`, `storyHighlights`, `monetizationRuleSets`, `monetizationRuleSetHistory`, `eligibilitySnapshots`, `revenueSourceHistory`; notification anti-spoofing; helper `canViewHighlight`.
- Functions: fail-closed monetization defaults, server rule-set evaluation, payout/earnings guards, `onHighlightWritten`.
- Backend: message relay disabled by default.
- Fixed `undefined`-field Firestore writes in rule-set/Highlights code. Tests: 170 verification tests (0 skipped), static rules checks, emulator test `round3.rules.test.mjs` (not run).

### Final audit pass
- Replaced the last legacy-blue usages (Admin checkbox accents, dashboard chart, Reels heart fill) with design tokens; widened the guard test to `accent-`, `fill-`, `stroke-`.
- Added `docs/BANA_FINAL_AUDIT_REPORT.md` (integrity, change classification, design status).

### One-command deploy
- Added `deploy-all-termux.sh`: finds the ZIP in Download, verifies it, unpacks to a clean folder, runs pre-flight (export check + verification suite), deploys User Site + Admin to `movilover/Bana` via `bana-oneshot-deploy.sh`, and confirms both live pages return HTTP 200. Never publishes Firebase rules/functions.
