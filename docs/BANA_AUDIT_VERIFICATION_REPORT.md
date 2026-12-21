# BANA — Audit Verification Report (Update Prompt 01)

Date: 2026-12-12 · Scope: documentation only. No application code, rules, configuration, or dependencies were changed. No secrets are reproduced.

Status vocabulary: **VERIFIED** (re-checked against source in this pass) · **PARTIALLY VERIFIED** · **NOT VERIFIED** (could not be checked) · **NOT FOUND** (claimed item absent) · **CORRECTED** (earlier claim was wrong and the audit was fixed).

Method split: **S** = static inspection (reading/grep/diff). **E** = executed test. Every line below says which.

---

## 1. Environment actually available

| Item | Result |
|---|---|
| Project tree | 408 files; unchanged from the uploaded zip (`diff -rq` vs fresh unzip shows only the three report files in `docs/`) |
| `node_modules` | Not installed; **no network** → `npm ci` impossible |
| Package contents | `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `functions/`, `security/` are **NOT FOUND** in the zip |

## 2. Tests executed in this pass (E)

| Command | Result |
|---|---|
| `npm run test:verification` | 86 tests: **81 pass, 0 fail, 5 skipped** (rules-parity tests; rules file absent) |
| `npm run test:providers` | **11 / 11 pass** |
| `npm run test:storage` | **7 / 7 pass** (in-process fakes; not live providers) |
| Backend/calling test | Not runnable — backend dependencies not installed. **NOT VERIFIED** |
| `lint` (tsc), `build` (Vite), Vitest DOM suites, rules/emulator tests, browser/mobile/E2E | **NOT EXECUTED** (no dependencies, no network, no rules files, no browser) |

## 3. Claim-by-claim verification (S unless stated)

| # | Claim in earlier audit | Status | Evidence |
|---|---|---|---|
| 1 | Rules, storage rules, indexes, `functions/` absent from package | **VERIFIED** | `ls` → all absent; 5 tests skip for this reason (E) |
| 2 | 35 identical + 4 diverged library files between `src/lib` and `admin/src/lib` | **VERIFIED** | `cmp` loop: 35 identical, 4 differ |
| 3 | Only one no-op handler; zero `href="#"` | **VERIFIED** | grep: 1 (`GlobalCallOverlay.tsx:364`, `disabled`), 0 |
| 4 | Admin policy form clamps followers (`Math.max(100, … \|\| 1000)`) | **VERIFIED** | `AdminMonetizationAdsFinanceSection.tsx:529` |
| 5 | Policy read failure returns default with monetization ON | **VERIFIED** | `monetization.ts` L113 returns `DEFAULT_MONETIZATION_POLICY`; L36 `monetizationEnabled: true` |
| 6 | Function-fallback predicate matches network/cors/internal | **VERIFIED** | `monetization.ts` L52–62 (3 matching terms) |
| 7 | Policy history written after the transaction (non-atomic) | **VERIFIED** | transaction at L621, history `addDoc` at L636 |
| 8 | Admin money paths write from the browser on fallback | **VERIFIED (code)** / **NOT VERIFIED (runtime)** | `handleDecision` L96; `creatorEarnings` `addDoc` L284; ad-deposit `updateDoc(adPayments)` L1483 + wallet `increment` L1492; marketplace payment updates L1391, L1429. Whether rules block these writes is unknowable without rules. |
| 9 | Admin loads 32 capped fetches, up to 1,930 docs | **VERIFIED** | script count: 32 fetches, caps sum 1,930 |
| 10 | `/api/messages/relay` has no membership check and no recipient cap | **VERIFIED** | no participant/member references in the file; the only `slice` limits the preview text (L36); `recipientIds` is mapped unbounded (L19) |
| 11 | Duplicate-upload fingerprint is `name:size:lastModified` | **VERIFIED** | `uploadTracker.ts` L55–57 |
| 12 | Reel/profile share links omit `BASE_URL` (story link includes it) | **VERIFIED** | `ReelsPage.tsx:914` 0 hits; `ShareToMessengerModal.tsx` L79 has it, L81–82 do not |
| 13 | Default theme is `light` | **VERIFIED** | `ThemeContext.tsx:23` |
| 14 | `PostCard` never writes `posts.likesCount` | **VERIFIED** | 0 matches for a `likesCount` write |
| 15 | Full payout account identifier stored in `accountLabel` | **VERIFIED (client side)** | `CreatorStudioPage.tsx:442` sends `payoutAccount.trim()` as `accountLabel`; masking applies only to the profile |
| 16 | 91 `getDocs` sites; 12 files with `onSnapshot` | **VERIFIED** | counts match |
| 17 | Bottom nav has 7 links + Create button | **VERIFIED** | 7 `to=` in L490–610 |
| 18 | Orphan `s3SigV4.ts` | **VERIFIED** | 0 importers |
| 19 | `SUPER_ADMIN_RECOVERY.md` exists only under `admin/docs/` | **VERIFIED** | `find` |
| 20 | Provider test uses admin-supplied `endpointUrl` | **PARTIALLY VERIFIED** | assignments at `providerAdapters.ts` L57, L138; I did not re-read the probing code to confirm which requests are made |
| 21 | Admin has no dedicated Stories moderation | **CORRECTED** | Content module has a Stories tab with remove/restore/delete (`AdminContentSection.tsx` L176). Audit fixed. Remaining gap: 40-row cap, no viewer/report drill-down confirmed |
| 22 | Live follower count helper used by studio only | **CORRECTED** | also used by `ProfilePage.tsx` and `socialCounts.ts`. Audit fixed |
| 23 | Cloud Functions are required for earnings, payouts, qualified views | **PARTIALLY VERIFIED** | client calls and error messages confirm dependency; the functions themselves are absent, so their behaviour is **NOT VERIFIED** |
| 24 | Rules allow/deny specific writes (e.g. client notifications to others) | **NOT VERIFIED** | rules absent |
| 25 | Firebase ID-token verification is sound | **PARTIALLY VERIFIED** | reviewed in code; no executed backend test |
| 26 | Messenger, Stories viewer/composer, Reels composer, Communities, Marketplace checkout, Settings work | **NOT VERIFIED** | inventoried, not traced (audit already says so) |
| 27 | Design/mobile findings | **NOT VERIFIED** | static reading only; no rendering |

## 4. Corrections made to earlier documents

- `BANA_COMPLETE_PLATFORM_AUDIT.md`: Stories moderation row corrected (#21); follow-count helper wording corrected (#22); provider-test wording tightened (#20).
- `BANA_MASTER_PRODUCT_BLUEPRINT.md`: admin IA no longer proposes a "dedicated" Stories module as new; it says the existing tab needs filters, reports, and pagination.
- Earlier statements that "no files were modified" remain true: only `docs/` gained files.

## 5. Completeness check against Prompt 01's required list

| Required element | Present in audit/blueprint? |
|---|---|
| Feature inventory with working/partial/broken/NV | Yes (§3) — but many areas are NV, stated openly |
| Broken buttons/interactions | Yes (§5): none fake; several inert on Spark; unsafe-fallback buttons listed |
| Missing functionality, UI/UX, monetization, admin, security, performance, DB/API, mobile | Yes (§4–§12; mobile is static-only) |
| Prioritised roadmap | Yes (audit §13, blueprint §9) |
| Per-issue: path, function, behaviour, dependencies, priority, test | Yes for Critical/High and the Medium table (some Medium/Low rows are terse; no per-issue test for LOW items) |

## 6. Limitations

- Only ~a dozen files were read end to end; the rest of the ~89k lines were pattern-scanned or inventoried.
- Behaviour that depends on Firestore rules, Cloud Functions, Supabase migrations, or the Cloudflare worker is unverified.
- No code was run in a browser; "works" never means "executed" in these documents.

## 7. GO / NO-GO for Prompt 02 (Admin-configurable Monetization Engine)

**NO-GO for implementation as specified; GO for a preparatory step.**

Blockers:
1. Rules, storage rules, functions, and indexes are not in the working tree — an engine that must "enforce backend authorization" and "calculate from server records" cannot be built or tested without them.
2. Dependencies cannot be installed here, so the required "actual lint/typecheck/build/tests" cannot run in this environment.
3. Open business decisions: where the trusted server runs (Blaze vs Node backend), and which revenue sources, if any, fund creators.

To proceed: supply the complete project including the security/Firebase files (or confirm a place to run `npm ci` and the Firebase emulator), and answer the server-host question. Prompt 02 should then be run on its own, as the prompt pack instructs, and reviewed before Prompt 03.
