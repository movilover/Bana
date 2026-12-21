> **SUPERSEDED.** Written before the original security bundle was supplied. Statements that firestore.rules / storage.rules / indexes / functions are absent are no longer true. Current status: `docs/BANA_BLOCKERS_AND_OWNER_ACTIONS.md`, `docs/BANA_FINAL_RELEASE_REPORT.md`.

# Remediation Round Report

Starting point: my own `BANA_SITE_UPDATED.zip` (the pack text describes it; I validated the source rather than trusting reports). No completed monetization/ledger/provider/share-URL work was redone; 0 regressions found (all earlier tests still pass).

## Status by item
| Item | Status | What was done / why not |
|---|---|---|
| A Trusted server | **BLOCKED** (owner decision #2) | No server writer, no earnings, payouts stay disabled; qualified metrics stay UNKNOWN. `proposed_server/` remains an unverified proposal. |
| B Post permalink | **DONE (code) / NOT TESTED in browser** | `/post/:postId` + `PostDetailPage` (fail-closed visibility: published/author/admin, public, followers, friends, only-me, block either way, neutral "unavailable" message, sign-in prompt). Pure rules `postVisibility.ts` unit-tested 8/8. Reaction notifications and message shares now link to the permalink. Client check is a UX gate; **rules enforcement BLOCKED (#1)**. |
| B Trusted like counters | **BLOCKED** (#2) | `likesCount` still depends on a server counter. |
| B Persisted content hash / dedupe | **NOT DONE** | Needs a schema field + rules change that cannot be validated (#1). Counting already ignores duplicate hashes once the field exists. |
| B Full flow exercise (create/edit/delete/like/comment/save/report/hide) | **NOT TESTED** | No browser. |
| C Reels view stream / upload pipeline / autoplay in browser | **BLOCKED / NOT TESTED** | Needs trusted backend (#2) and a browser (#4). Qualified metrics remain UNKNOWN. |
| D Highlights | **NOT DONE** | Existing "highlights" are only a comma-separated text list in the profile editor. A real story-based Highlights feature needs a new collection, rules, and UI that cannot be verified here; building it unverified would risk exposing private stories. |
| D Story viewer lists / visibility rules / expiry cleanup | **BLOCKED** (#1) | Admin Stories moderation tab exists (retained). |
| E Messenger participant check | **BLOCKED** (#2) | Relay input hardening from the earlier round remains. Calls: STUN-only; **not claimed to work**; TURN/SFU needed (#3). No end-to-end-encryption claim is made anywhere. |
| F Profile privacy / restrict / lists | **BLOCKED** (#1) | No change: making this safe requires rules; I did not widen any query. |
| G Admin cursor pagination | **DONE (code) / NOT TESTED in browser** | "Load older" bars under Members, Posts, Creator applications, Reports, Audit entries (`createdAt` cursor, de-duplicated, stops when exhausted). Pure helpers tested 4/4. Pending applications/payouts were already always loaded. Other lists (comments, stories, reels, campaigns…) still capped. A data refresh (`loadAll`) resets lists to the first page. Members loaded this way have no e-mail column data (e-mails are fetched only for the first page). |
| G Global search / pending inbox / wallet / fraud queue | **NOT DONE** | Wallet/fraud need a trustworthy data source (#2). Search/inbox are UI work I could not verify. |
| G Role matrix in rules / bootstrap e-mail retirement | **BLOCKED** (#1, #5) | Not touched, to avoid locking out the owner. |
| H Design system | **NOT DONE** | Requires visual verification in a browser (#4). Unverified restyling of a ~90k-line UI would risk regressions. |
| I Notifications / search / communities | **BLOCKED** (#1) | Client-created notifications remain (dedupe keys already used in places). Search inspected earlier: public/published filters only. |

## Verification (this round)
| Check | Result |
|---|---|
| `npm run test:verification` | **PASS** 143 tests: 138 pass, 0 fail, 5 skipped (rules absent) |
| New tests | post-visibility 8/8, admin-paging 4/4 |
| `tsc --strict` on `postVisibility.ts` | PASS |
| Stubbed typecheck vs original | 0 new real errors (1 lucide-stub icon-name error, same class as baseline) |
| `test:providers` / `test:storage` | PASS 11/11, 7/7 (re-run below) |
| Official lint/build/DOM/E2E/emulator | **BLOCKED** (#1, #4) |

## Files changed this round
Added: `src/lib/postVisibility.ts`, `src/pages/PostDetailPage.tsx`, `admin/src/lib/adminPaging.ts`, `admin/src/components/admin/LoadMoreBar.tsx`, 2 test files, 2 docs. Modified: `src/App.tsx` (route), `src/components/feed/PostCard.tsx` (notification link), `src/components/feed/ShareToMessengerModal.tsx` (post share link), `admin/src/pages/AdminPage.tsx` (pagination), `package.json` (test list). Deleted: none.

## Final acceptance gate: NOT MET
Original rules/indexes/trusted server absent; builds and E2E not run; Phase 10 and several features not implemented. This ZIP is a **development checkpoint**, not a production release.
