# Security Merge Plan & Report (Prompts 01–02)

Principle: the original bundle is **policy intent**, not automatically current truth. Nothing was blindly overwritten; additions are additive and default-deny is preserved.

## File-by-file
| File | Action | Detail |
|---|---|---|
| `firestore.rules` | **Merged** (2,423 → 2,545 lines) | +helper `canViewHighlight`; +6 collection blocks (`commentDislikes`, `storyHighlights`, `monetizationRuleSets`, `monetizationRuleSetHistory`, `eligibilitySnapshots`, `revenueSourceHistory`); notifications create rule tightened. Everything else untouched. See `BANA_SECURITY_CHANGELOG.md`. |
| `storage.rules` | Copied unchanged | 13 per-path owner-write blocks + default deny. Static finding: the current app code has **no Firebase Storage uploads** (`getStorage` is initialised but no `ref`/`uploadBytes` is used; media goes through the R2/B2/Supabase/Cloudinary adapters), so these rules are currently a defence-in-depth backstop only. The `messages/{conversationId}/{uid}/…` path has no participant check in storage rules (relevant only if Firebase Storage is ever used for chat media). **Not emulator-tested.** |
| `firestore.indexes.json` | Copied unchanged, validated | 75 indexes. New queries added this run are single-field/equality-only (no composite index required). |
| `functions/src/index.ts` | **Modified** | fail-closed monetization defaults; published rule-set evaluation; payout refusal until configured; earnings require explicit revenue-share config; new `onHighlightWritten`. |
| `functions/src/monetizationMetrics.ts`, `monetizationRules.ts` | **Added** | server-side counting + shared pure engine (drift-guarded copy). |
| `firebase.json` | **Merged** | project hosting config kept; `firestore`, `storage`, `functions`, `emulators` sections added from the bundle. |
| `.firebaserc` | Unchanged | identical in both. |
| `tests/security/*.mjs` (12) + new `round3.rules.test.mjs` | Copied + 1 added | emulator tests; **NOT EXECUTED**. Own `package.json` (deps not added to root lockfile). |
| `scripts/validate-indexes.mjs`, `preflight-rules-tests.mjs`, 2 migration scripts | Copied; preflight path adapted | |
| `.github/workflows/deploy-firebase-rules.yml`, `deployment/firebase-rules-termux.sh` | Copied | |
| `docs/SUPER_ADMIN_RECOVERY.md` | present | |

## Collection ↔ rules coverage (automated, runs in `npm run test:verification`)
99 collections referenced by the app (+ constant-referenced ones). **Before:** `commentDislikes`, `revenueSourceHistory` + 4 new collections had **no rule** (default-deny → features silently broken). **After:** 0 uncovered. Rules for 9 collections no longer used by the app (`advertiserAccounts`, `apiUsageRecords`, `candidates`, `databases`, `fcmTokens`, `messageRequests`, `participants`, `signals`, `userMutes`) were **kept** (harmless; removing is an owner decision).

## Findings NOT fixed (need an owner decision or emulator proof)
| # | Finding | Severity | Why not changed |
|---|---|---|---|
| S1 | `stories` get/list allow **any signed-in user** to read friends/followers-only stories | **High** | `StoryCarousel` runs one unconstrained global query; a stricter rule would break all story rings. Needs client redesign (public query + per-author queries) **and** emulator proof. Locked by a guard test so a future fix is deliberate. |
| S2 | Hard-coded bootstrap Super Admin e-mail inside the rules | High | Retiring it could lock the owner out; needs custom-claim migration + recovery test (kill-switch exists: `adminBootstrap/state`). |
| S3 | `isAdmin()` is true for **any** `adminRoles/{uid}` document (any role string) | Medium | Narrowing could remove access from existing staff; verify role values first. |
| S4 | Finance Managers may directly write `creatorEarnings`, `earningEvents`, ledger entries and update `payoutRequests` from clients | Medium | An existing emulator test encodes this as intended; no current client code does it. Recommend `allow write: if false` (server-only) once the functions are deployed and verified. |
| S5 | `adminSettings` is publicly readable (`get, list: if true`), incl. legacy `adminSettings/monetization` | Low–Med | Some clients read settings; needs per-document split. |
| S6 | `recordQualifiedContentView` accepts client-reported watch seconds | Med | Not "verified" data; excluded from eligibility (engine reports qualifiedViews as *unknown*) and earnings are 0 unless revenue share is explicitly enabled. |
| S7 | Notifications can still carry arbitrary (bounded) text from any signed-in user to non-blocked users; no rate limit in rules | Low–Med | Server-created notifications already exist for follow/like/comment/message; client creation should be retired later. |
