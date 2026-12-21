# BANA — Complete Platform Audit (Prompt 01)

| | |
|---|---|
| Audit date | 2026-12-12 |
| Package audited | `BANA_SITE_FINAL_checked.zip` (408 files, ~89k lines of TS/TSX/JS/SQL/MD) |
| Phase | **Audit and blueprint only.** No application code, rules, Firebase config, or dependencies were changed. Only the two files under `docs/` named in the brief were added. |
| Method | Static code reading and tracing, targeted pattern scans, and the tests that can run offline. No browser, emulator, or deployed backend was available. |

> **Evidence rule used throughout.** A feature is only called **WORKING (code-traced)** if I followed its code path end to end and found no defect. Nothing in this report is **VERIFIED BY EXECUTION** unless it appears in §2 (tests actually run). Everything else is **PARTIAL**, **BROKEN**, or **NOT VERIFIED**. No secret values are reproduced here; the bootstrap Super Admin e-mail and Firebase API key are referred to by description only.

---

## 0. Read this first — what this audit could not see

1. **`firestore.rules`, `storage.rules`, `firestore.indexes.json`, `functions/`, and `security/` are NOT in this zip.** The repo's own docs (`SECURITY.md`, `ENVIRONMENT.md`, `README.md`, `BANA_GUIDE_BN.md`) say they ship in a separate `BANA_SECURITY_FIREBASE_FILES.zip`. Consequently:
   - Every statement about "what Firestore allows" below is **inferred from client code and docs, and is NOT VERIFIED**.
   - Every Cloud Function the client calls (`evaluateCreatorEligibility`, `submitMonetizationApplication`, `requestCreatorPayout`, `processPayoutRequest`, `recordQualifiedContentView`, `trackAdDeliveryEvent`, `adminAdjustOrConfirmCreatorEarnings`, `reviewMonetizationApplication`, `reviewAdPayment`, …) is **unauditable** here.
   - 5 of 86 verification tests are skipped because they look for `../BANA_SECURITY_FIREBASE_FILES/firestore.rules`.
2. **Dependencies are not installed and the network is disabled**, so `tsc`, `vite build`, the DOM test suites, and the backend build could not run (see §2).
3. I did **not** read all ~89k lines. I fully read the monetization, ads, backend, routing, shell, and admin-money code; sampled and pattern-scanned the rest. Areas not traced are marked NOT VERIFIED in §3 rather than assumed working.

**Consequence for the next phase:** the Advanced Monetization Engine cannot be safely built until the rules and `functions/` are in the working tree and the rules emulator can run (Roadmap step R0).

---

## 1. Overall assessment

BANA is a large, broadly feature-rich React 19 + Firebase (Spark-first) application with a separate admin SPA, an optional Node/WebSocket backend for calling, a Cloudflare media-broker worker, and Supabase SQL for messaging/calling. Code quality is better than typical for a project of this size: honest empty-states, transactional policy saves, optimistic-UI rollback, deterministic doc IDs for idempotent writes, and an explicit "no fake data" culture. A scan found **only one no-op handler** (an intentionally disabled button) and no lorem/mock datasets.

The weaknesses are structural, not cosmetic:

- **The money path is not operational in the default (Spark) deployment and is unsafe in the fallback path.** With Cloud Functions disabled (the default), no code creates earnings, creators cannot request payouts, and the admin earnings/approval/ad-deposit screens fall back to **multi-step browser writes**.
- **Monetization policy is a fixed schema**, not an admin-defined rule set. Only one eligibility threshold (`minFollowers`) exists, and the admin form clamps it to ≥100.
- **All engagement and view numbers are client-reported** (the repo's own docs say never to use them for payouts) — yet the natural monetization inputs are exactly those numbers.
- **~35 library files are byte-identical copies** across `src/` and `admin/src/`, and shared types have already drifted.

---

## 2. Tests actually executed

| Command | Result | Notes |
|---|---|---|
| `npm run test:verification` | **81 pass, 0 fail, 5 skipped** (86 total) | The 5 skips are rules-parity tests; rules file absent |
| `npm run test:providers` | **11 / 11 pass** | |
| `npm run test:storage` | **7 / 7 pass** | Runs against in-process fakes; proves adapter logic, not live providers |
| `node tests/calling/backend-and-providers.test.mjs` | **FAILED TO START** | `Cannot find module backend/node_modules/ws` — backend deps not installed (no network). Result: **NOT VERIFIED** |
| `npm run lint` (`tsc --noEmit`) | **NOT EXECUTED** | `node_modules` absent; a global `tsc` without React/Firebase types would give meaningless errors |
| `npm run build` (Vite) | **NOT EXECUTED** | Same reason |
| `npm run test:ui:dom`, `test:admin:dom` (Vitest) | **NOT EXECUTED** | Vitest/jsdom not installed |
| Firestore/Storage rules tests | **NOT EXECUTED** | Rules files not in package; emulator unavailable |
| Browser / E2E / mobile / accessibility | **NOT EXECUTED** | |

Post-run check: `diff -rq` between a fresh unzip and the working copy showed **no differences** before the two report files were added.

---

## 3. Feature inventory and classification

Legend: **WT** = working, code-traced, not executed · **P** = partially working / conditional · **B** = broken or defective · **NV** = not verified (existence only) · **PH** = placeholder/disabled by design.

### 3.1 User application (`src/`)

| Area | Evidence | Class | Notes |
|---|---|---|---|
| Routing / 404 / feature gates | `src/App.tsx` | **WT** | Every `navigate()`/`to=` literal I extracted maps to a defined route (37 `/profile/`, 22 `/discover`, …). `FeatureRoute` honours `platformSettings.enable*`; admins bypass. |
| Auth (email, Google, modal, reset) | `AuthContext.tsx` (821 lines), `AuthPages.tsx`, `AuthModal.tsx` | **NV** | Existence confirmed; flows not traced. |
| Follow / unfollow / requests / block | `socialGraph.ts` L202–300 | **WT** | Deterministic `userFollows/{a}_{b}` IDs → idempotent. Accept uses `writeBatch`. |
| Friend requests | `socialGraph.ts` L300–380 | **WT** | `acceptFriendRequest` batched; `unfriendUser` swallows partial failures (`.catch(() => {})`). |
| Post reactions (like menu) | `PostCard.tsx` L396–455 | **P** | Writes `postLikes/{post}_{uid}` and rolls back optimistic UI on error (good). **Never updates `posts.likesCount` in Firestore** — displayed totals depend on a Cloud Function that is off on Spark. Notification `linkUrl` points to the author's profile, not the post. |
| Comments | `comments.ts`, `CommentsPage.tsx` | **NV** (create path **WT**) | `createHardenedComment`, soft-delete/restore/purge exist. |
| Stories | `StoryCarousel.tsx` (1021 lines) | **NV** | Expiry is evaluated client-side from `expiresAt`. A test covers grouping/ring/reactions (not executed). |
| Reels | `ReelsPage.tsx` (1703), `ReelUploadModal.tsx` | **NV** | View counting goes through `videoDistribution.ts` (client-reported, rate-limited to 90/hr/device client-side). |
| Create post / media upload | `CreateModal.tsx` (1258), `mediaUtils.ts` | **P** | Real multi-provider upload with checksum and backup copy; "no fake success" design. Duplicate detection is in-flight only (see UP-01). |
| Messenger (1:1, groups, voice, share) | `MessengerPage.tsx` (2651) | **NV** | Large; not traced. |
| Calling (WebRTC + optional backend) | `CallContext.tsx`, `webrtcCalling.ts`, `backend/` | **P** | STUN-only; TURN/SFU not provided. In-call "switch to video" is a deliberately disabled no-op (`GlobalCallOverlay.tsx:364`). |
| Notifications | `NotificationsPage.tsx`, `NotificationPopup.tsx` | **P** | `linkUrl` validated as same-origin path (good). Notifications are **written by the acting client** to other users' inboxes (see SEC-04). |
| Search | `SearchPopup.tsx` | **NV** | |
| Discover / feed | `DiscoverPage.tsx` | **NV** | |
| Go Live | `LiveSetup.tsx` | **PH** | Camera/mic preview only; "Start Live" is `disabled`. UI says so honestly. |
| Communities / group chat | `CommunitiesPage.tsx`, `CommunityDetailView.tsx` | **NV** | |
| Marketplace / cart / seller | `MarketplacePage.tsx`, `CartDrawer.tsx` | **NV** | Order total integrity depends on rules (absent). |
| Saved, Settings, Verification | | **NV** | |
| Creator Studio | `CreatorStudioPage.tsx` (1541) | **P** | UI complete (7 tabs: overview, earnings, performance, eligibility, applications, payments, guidelines). Data depends on functions that are off on Spark; see §6. |
| Ads Manager (advertiser) | `AdvertisePage.tsx` (1480) | **P** | Admin-run sponsored campaigns are the only ad source; no external ad network. |
| Dark / light theme | `ThemeContext.tsx` | **P** | Works via class + system preference; **default is `light`** not "system". 1,365 `dark:` variants; ≥23 hard-coded `#F3F6FA` and other literal hex colors bypass tokens. |

### 3.2 Admin panel (`admin/src/`) — one SPA, role-gated modules

22 modules (see §7). All render; money-moving ones are analysed in §6 and §7.

### 3.3 Backend (`backend/src`) and worker

| Component | Class | Notes |
|---|---|---|
| `/api/calling/*`, `/api/notifications`, `/api/uploads/validate` | **NV** | Not executed. |
| `/api/messages/relay` | **B** (security) | See SEC-02. |
| `/api/admin/*` | **P** | Role-gated by token claim; provider test takes an admin-supplied URL (SEC-06). |
| Auth middleware | **WT** (review) | Verifies Firebase RS256 via Google certs, checks `aud`/`iss`/`exp`/`nbf`; test HMAC path disabled in production. No revocation check. |
| `workers/bana-media-broker` | **NV** | 747 lines, not read in depth. |
| `database/supabase/migrations` | **NV** | Never executed against Postgres (per repo docs). |

---

## 4. Issue register

Format per issue: **ID — title · Priority.** Then file / symbol, existing behavior, expected behavior, change needed, dependencies, test.

### 4.1 Critical

**MON-01 — Money-moving writes fall back to non-atomic browser writes · Critical**
- **File / symbol:** `admin/src/components/admin/AdminMonetizationAdsFinanceSection.tsx` — `AdminMonetizationSection.handleDecision` (L96–140), the "Confirm / Adjust Creator Earnings" form `onSubmit` (L262–315), `AdminFinanceSection` ad-deposit approval (≈L1474–1520) and marketplace-payment verify/refund (≈L1378–1440). Gate: `isFunctionsFallbackError` in `src/lib/monetization.ts` L52–62.
- **Existing:** If the Cloud Function throws *or the app is on Spark (default)*, the browser performs 2–4 separate writes (`creatorEarnings` + `financialTransactions` + audit; `creatorApplications` + `users.isCreator` + `creatorEligibility`; `adPayments` + `advertisers.walletBalanceUsd` increment + ledger). No transaction, no idempotency key. `isFunctionsFallbackError` also matches messages containing `network`, `cors`, `unavailable`, `internal` — so a function that **partially succeeded and then errored** triggers the fallback and **double-applies**.
- **Expected:** Money and privilege changes are applied once, atomically, and server-authorised, with an append-only ledger.
- **Change:** Remove every client money fallback; fail closed with a clear message (as `processPayoutRequest` and `submitCreatorPayoutRequest` already do). Move creator-state changes into one server transaction. Until a server exists, make these screens read-only.
- **Depends on:** R0 (rules+functions in tree), Blaze decision (BD-1).
- **Test:** Rules-emulator test that a non-server principal cannot write `creatorEarnings`, `financialTransactions`, `advertisers.walletBalanceUsd`; unit test that fallback is not taken for `functions/internal` after a call was dispatched.

**SEC-01 — Server-side enforcement unauditable: rules, storage rules, functions, indexes missing · Critical**
- **Files:** (absent) `firestore.rules`, `storage.rules`, `functions/`, `firestore.indexes.json`. Referenced by `SECURITY.md`, `ENVIRONMENT.md`, `tests/verification/video-rules-parity.test.mjs` (skips 5 tests).
- **Existing:** Repo docs state rules were never run in an emulator and "the project is not verified" (`KNOWN_LIMITATIONS.md` §A, §F).
- **Expected:** The deployable source of truth for authorization lives in the same repository as the client that depends on it, with emulator tests in CI.
- **Change:** Add the rules/functions/indexes to the repo (without changing them), run `@firebase/rules-unit-testing` suites, and wire into `npm run check`.
- **Depends on:** none (this is step R0).
- **Test:** `firebase emulators:exec` with the rules suite; parity test must go from SKIP to PASS.

### 4.2 High

**MON-02 — Eligibility is a fixed schema; only followers is a numeric requirement · High**
- **File / symbol:** `src/types/bana.ts` `MonetizationPolicy` (L619); `src/lib/monetization.ts` `DEFAULT_MONETIZATION_POLICY`, `computeEligibilityDeterministic` (L100–185); admin form state L80–94.
- **Existing:** Configurable: followers, payout minimum, qualified-view seconds, email/adult/original toggles, regions, split %. **Missing entirely:** min posts, videos, Reels, Stories, account age, qualified views, engagement, per-rule enable/disable.
- **Expected:** Admin-defined rule set (see Blueprint §4).
- **Change:** New `monetizationRules` model and server-side evaluator; see Blueprint.
- **Depends on:** SEC-01, MON-04.
- **Test:** Unit tests per rule type (threshold met / one short / rule disabled / missing data → "unknown", never "pass").

**MON-03 — Admin cannot set requirements the way the brief requires · High**
- **File / symbol:** `AdminMonetizationAdsFinanceSection.tsx` L515–540.
- **Existing:** `minFollowers: Math.max(100, Number(minFollowers) || 1000)` — values below 100 are raised to 100 and `0` becomes **1000**. `qualifiedViewMinSeconds` floors at 3; share clamped 1–95; payout min floors at 1 (and `0` → 10). Hidden hard-coded fallbacks (1000 / 10 / 5 / 55) silently override admin intent.
- **Expected:** Admin may set any sane value including 0/disabled; bounds are explicit, visible, and documented.
- **Change:** Replace `||` defaulting with explicit validation and per-field min/max shown in the UI.
- **Test:** Form test: enter `0`, `50`, empty → saved value equals what the admin entered or a visible validation error.

**MON-04 — Eligibility inputs are not genuine, verified records · High**
- **File / symbol:** `monetization.ts` `computeEligibilityDeterministic`; `CreatorStudioPage.tsx` L280–320; `PostCard.tsx` L396–455.
- **Existing:** `hasOriginalContent = postsCount + reelsCount >= 1` (any post counts as "original"). `postsCount`/`reelsCount` are counted in the browser. `followersCount` on the profile is maintained only by Cloud Functions; on Spark it is stale (a live-count helper `fetchLiveFollowCounts` is used by the eligibility evaluator and `ProfilePage`). `likesCount`/`viewsCount`/`qualifiedViewsCount` are client-written or function-written; `PostCard` never writes `likesCount`. `submitCreatorApplication` fallback stores a browser-supplied `followerCountAtApply`.
- **Expected:** A server-computed snapshot, stored with timestamp and rule version, which the admin sees at review time.
- **Change:** Server evaluator counts source documents (published, public, not removed, unique-content), excludes self-engagement and flagged accounts, stores `eligibilitySnapshots`.
- **Test:** Seed emulator with known posts/follows; assert counts; assert removed/draft/private content excluded.

**MON-05 — Earnings pipeline is inert on Spark; UI could imply otherwise · High**
- **Existing:** The only writers of `earningEvents`/`creatorEarnings` are Cloud Functions (not shipped) and the admin manual-adjust form (MON-01). `recordQualifiedView` silently returns `false` on any error. `requestCreatorPayout` throws "needs the BANA server". `adPoolCpmUsd` defaults to 0. Source types `video_ads`, `reels_ads`, `sponsored_content`, `brand_campaign`, `platform_program`, `ad_rev_share` exist as enum values with **no producing code** in this package.
- **Expected:** Creator Studio states plainly which revenue sources are live and shows $0 with the reason when none are.
- **Change:** Add a "Revenue sources" status card driven by admin config (see Blueprint §3); hide the withdraw CTA unless payouts are live.
- **Test:** Spark build: Studio shows "Payouts not enabled" rather than an empty balance with a Withdraw button.

**MON-06 — Fail-open default policy on read failure · High**
- **File / symbol:** `src/lib/monetization.ts` `fetchMonetizationPolicy` (L64–118): `catch { return DEFAULT_MONETIZATION_POLICY }` where the default has `monetizationEnabled: true` and 1,000 followers.
- **Existing:** If the policy read fails (offline, rules denial, quota), every client behaves as if monetization is ON with hard-coded thresholds.
- **Expected:** Unknown policy ⇒ monetization treated as unavailable; never invent thresholds.
- **Change:** Return `{ status: 'unavailable' }` and render a retry state.
- **Test:** Mock `getDoc` rejection → Studio shows "temporarily unavailable", no Apply button.

**MON-07 — Eligibility history and policy audit trail not atomic · Medium→High for finance**
- **File / symbol:** `monetization.ts` `savePolicyWithHistory` (L590–646): the policy write is a transaction; the `policyChangeHistory` `addDoc` happens **after** it. A failure between them leaves a changed policy with no history.
- **Change:** Write both in the same transaction/batch (history doc ID derived from version).
- **Test:** Force failure of second write → policy must not change.

**ADM-01 — Admin lists are capped with no pagination; old pending items become invisible · High**
- **File / symbol:** `admin/src/pages/AdminPage.tsx` L415–445: `creatorApplications` 60, `payoutRequests` 60, `reports` 60, `users` 80, `auditLogs` 80, `stories` 40 …, fetched once with `safeFetch(name,'createdAt',N)`.
- **Existing:** An application or payout older than the newest N cannot be seen or actioned; KPI counts are separate (`countWhere`) so tiles and tables can disagree.
- **Change:** Server-side filtered, cursor-paginated queries per module (status = pending first).
- **Test:** Seed 150 pending payouts → all reachable.

**SEC-02 — `/api/messages/relay` lets any signed-in user push events to any user · High**
- **File / symbol:** `backend/src/routes/messages.ts` `router.post('/relay')`.
- **Existing:** No check that the caller belongs to `conversationId`; `recipientIds` is unbounded; `preview` text (up to 120 chars of attacker text) is delivered to arbitrary users' sockets. The Supabase mirror inserts `sender_id` from the token but `conversation_id` is unvalidated beyond format.
- **Expected:** Server verifies membership and caps recipients (e.g., ≤ the conversation's participant list).
- **Change:** Look up participants server-side; ignore client `recipientIds`.
- **Test:** User A relays into B–C conversation → 403.

**SEC-03 — Bootstrap Super Admin e-mail is hard-coded in client and server defaults · High**
- **File / symbol:** `src/firebase.ts` (`BOOTSTRAPPED_ADMIN_EMAIL`), `admin/src/firebase.ts`, `backend/src/config.ts` (default for `SUPER_ADMIN_EMAILS`), plus rules/functions (not in package) and docs.
- **Existing:** A permanent privilege path by e-mail; also personal data in source. A kill switch exists per docs but is **not** retired by default. The user app's `AuthContext` also derives `adminRole` and shows admin bypass in `FeatureRoute`.
- **Change:** Move to claims-only admin; delete the e-mail constants after migrating the owner to a custom claim and verifying (docs reference `SUPER_ADMIN_RECOVERY.md`; it exists only under `admin/docs/`).
- **Test:** Rules tests: bootstrap e-mail without claim has no admin write access once retired.

**ARC-01 — Duplicated code and drifted types between `src/` and `admin/src/` · High**
- **Existing:** 35 library files are byte-identical copies (including `monetization.ts`, `marketplace.ts`, `paidVerification*.ts`, storage adapters); 4 have diverged (`ads.ts`, `mediaUtils.ts`, `socialGraph.ts`, `storage/storageManager.ts`); `admin/src/types/bana.ts` already lacks fields present in `src/types/bana.ts` (`workplace`, `layout`, `textTheme`, `trimStartSeconds`, `chatAccent`…). Money rules edited in one copy will silently diverge.
- **Change:** Extract `packages/shared` (types + pure cores) consumed by both builds; add a CI check that fails on drift until then.
- **Test:** CI diff check; shared-package unit tests.

### 4.3 Medium

| ID | Title | File / symbol | Existing → needed | Test |
|---|---|---|---|---|
| UP-01 | Duplicate-upload protection is trivial | `src/lib/uploadTracker.ts` `fileFingerprint`/`isDuplicateUpload` (L55–62) | Fingerprint = `name:size:lastModified`, checked only against uploads **in flight** in this tab. Re-uploading the same video later, renamed, or from another device is undetected. SHA-256 is computed (`mediaUtils.ts`) but not used for dedupe. → Store `contentHash` per creator, reject/flag repeats (matters for original-content rules). | Upload same file twice 1 min apart → second blocked/flagged |
| AD-01 | Ad impressions are easy to inflate and unrelated to creators | `src/lib/ads.ts` `trackAdDelivery` (L275–320) | Dedupe is `sessionStorage` (cleared by new tab); on Spark the fallback writes `adImpressions` from the browser. No spend is charged and nothing credits a creator. → Server counting, per-viewer caps, and an explicit decision on creator ad revenue (BD-2). | Two tabs → counted once per policy |
| SEC-04 | Notifications are written by the actor into the recipient's inbox | `PostCard.tsx` L420–433, `socialGraph.ts` `createSocialNotification` | Any user can create arbitrary `title/body/linkUrl` for another user unless rules prevent it (**NV**). → Server-generated notifications or rules that pin template/fields. | Rules test: non-matching body rejected |
| SEC-05 | Admin moderation/role claims trusted from token | `backend/src/middleware/auth.ts` | `adminRole` taken from the token claim; no revocation check (`checkRevoked`) or `auth_time` freshness for sensitive routes. | Revoked-token test |
| SEC-06 | Provider-test endpoint takes an admin-supplied URL | `backend/src/services/providerAdapters.ts` L57, L138 | Server uses admin-supplied `endpointUrl` for connectivity probes (assignments at L57 and L138; 4 s timeout). Admin-only, but allows probing internal addresses. → allow-list schemes/hosts; block private ranges. | SSRF unit test (127.0.0.1, 169.254.169.254) |
| SEC-07 | No Content-Security-Policy | `index.html`, `firebase.json` headers | Other headers are good (nosniff, frame, referrer). `index.html` is 75 KB with inline content. → Add CSP (report-only first). | Header test |
| SEC-08 | Public `/health` exposes socket stats; in-memory rate limits | `backend/src/server.ts` | `/health` unauthenticated and unlimited; limiter state is per-process (lost on restart/not shared). | Load test |
| PERF-01 | Admin loads 32 capped collection fetches on every mount | `AdminPage.tsx` L395–445 | One big `Promise.all` of 32 capped fetches (sum of caps = up to 1,930 documents) plus count queries and settings reads, on every admin load (Spark allows 50k reads/day). → Load per module, lazily. | Count reads in emulator |
| PERF-02 | 91 `getDocs` call sites; bounded-ness unverified | `src/**` | Pattern scan could not prove each has `limit()`/pagination; indexes unverifiable (file absent). | Emulator query-count test |
| NAV-01 | Share/copy links omit `BASE_URL` | `ReelsPage.tsx` L914; `ShareToMessengerModal.tsx` L81–82 | Story link uses `BASE_URL` (L79) but Reel/profile links use `origin/reels…`. Breaks on GitHub-Pages sub-path deployments the docs support. → single `buildShareUrl()`. | Build with `base=/x/`; copy link; open |
| NAV-02 | No post permalink route | `App.tsx` | Sharing a post shares the author's profile URL; reaction notifications link to the profile. → `/post/:id`. | Open notification → lands on post |
| MON-08 | Payout-method name case mismatch | `monetization.ts` defaults `['bKash','Nagad','Bank Transfer']` vs admin save `.toLowerCase()` (form L535) | After an admin save, labels change case; any comparison against stored `preferredMethod` can fail. | Save policy; open Studio payout tab |
| MON-09 | Eligibility `isGoodStanding` ignores strikes/reports/fraud flags | `computeEligibilityDeterministic` | Only `accountStatus === 'active'` and `!messagingRestricted`. | Flagged account → ineligible |
| ARC-02 | God components | `MessengerPage.tsx` 2651, `ProfilePage.tsx` 2541, `AdminMonetizationAdsFinanceSection.tsx` 1750, `AdminStorageRecoverySection.tsx` 1545 | Hard to test or review; money UI and money logic interleaved. | n/a |
| DOC-01 | Docs contradict the code | `KNOWN_LIMITATIONS.md` §B says one SPA build; repo has separate `admin/` package. `docs/PROMPT_*` reports claim fixes whose rules are absent. | Treat existing reports as claims, not evidence. | n/a |

### 4.4 Low

| ID | Title | Location |
|---|---|---|
| LOW-01 | Orphan module `src/lib/storage/s3SigV4.ts` (no importers) | `src/lib/storage/` |
| LOW-02 | `unfriendUser` swallows per-document errors | `socialGraph.ts` L378–385 |
| LOW-03 | Hard-coded hex colors (`#F3F6FA` ×23, `#0b1b4d`, `#31A24C`, `#F02849`) bypass theme tokens | `src/**/*.tsx` |
| LOW-04 | Default theme is `light`, not "system" | `ThemeContext.tsx` L23 |
| LOW-05 | Reaction notification deep-links to the profile instead of the post | `PostCard.tsx` L430 |
| LOW-06 | Go Live is a preview only (disabled by design, honestly labelled) | `LiveSetup.tsx` |
| LOW-07 | Firebase **web** API key is committed in two files. Web keys are public by design; ensure HTTP-referrer and API restrictions are set in Google Cloud. | `src/firebase.ts`, `admin/src/firebase.ts` |

---

## 5. Button and interaction audit

**Method:** (1) scanned all TSX for `onClick={() => {}}`, `href="#"`, `javascript:`, `onClick={undefined}`, "coming soon", TODO/FIXME, lorem/mock/dummy; (2) extracted all literal `navigate()`/`to=` targets and compared to the route table; (3) manually traced follow, reaction, comment-create, policy-save, application review, earnings adjust, payout processing.

| Finding | Result |
|---|---|
| No-op handlers | **1**: `GlobalCallOverlay.tsx:364` "Video" button — `disabled`, with a tooltip explaining it. Intentional. |
| `href="#"` / `javascript:` links | **0** |
| "Coming soon"/TODO/mock data in source | **0** in `src/`, `admin/src/`, `backend/src` |
| Dead route targets | **0** among literal targets (template-literal targets are consistent with defined patterns) |
| Buttons that appear to work but are inert in the default deployment | Creator **Withdraw** (throws "needs BANA server"), admin **payout Processing/Paid** (refuses, "Nothing was changed"), **qualified-view** recording (silent `false`), **Go Live → Start Live** (disabled), in-call **Video switch** (disabled) |
| Buttons that "succeed" via unsafe fallback | Admin approve/reject creator, confirm/adjust earnings, approve ad deposit, marketplace payment verify/refund (MON-01) |
| Not traced (NOT VERIFIED) | Most Messenger actions, Story composer/viewer, Reel composer, Search, Settings, Community admin, Marketplace checkout, mobile bottom-nav behaviour on device, modal focus/escape handling, form validation outside the paths above |

The honest summary: the code base is unusually free of fake buttons, but **"not fake" is not "verified"** — most interactions have never been exercised by an automated browser test.

---

## 6. Monetization audit (existing system)

### 6.1 What exists

| Capability | State |
|---|---|
| Monetization ON/OFF | **Exists** (`monetizationEnabled`) — plus a platform feature flag `enableMonetization` that hides Creator Studio |
| Admin-configurable requirements | **Partial** — 1 numeric (`minFollowers`) + 3 toggles + regions (MON-02/03) |
| Automatic eligibility | **Partial** — browser-side; server function not shipped (MON-04) |
| Creator application / needs-info / appeal | **Exists** — client + admin UI; decisions fall back to browser writes (MON-01) |
| Admin approve/reject/suspend/restore | **Exists** (same caveat) |
| Earnings dashboard, history | **Exists** (UI) — no data source on Spark (MON-05) |
| Wallet | **Derived** from ledger (`computeEarningsSummary`): confirmed − reserved/paid payouts; there is no wallet document |
| Withdrawal requests | **UI exists; creation requires Cloud Function** (throws on Spark) |
| Admin payout management | **Exists**; refuses without Cloud Function (correct) |
| Policy history | **Exists** (immutable `policyChangeHistory`, versioned) — not atomic (MON-07) |
| Fraud / fake-engagement detection | **Does not exist** for creators. Smart Video has report/suspicion heuristics on rankings only; rules bound client counters but "cannot prove playback" (repo docs). |

### 6.2 Revenue sources — separate classification

| Source | Implemented in this package? | Needs external provider? | Needs business decision? |
|---|---|---|---|
| Sponsored campaigns (advertiser-funded) | **Yes, partly:** campaigns, creatives, review, deposits, wallet, impressions/clicks. Spend deduction and settlement run server-side (**not shipped**). | No | Yes — will any of this be shared with creators? |
| Creator share of ad revenue (`ad_rev_share`, `video_ads`, `reels_ads`) | **No producing code.** Enum values and an admin-typed `adPoolCpmUsd` (default 0) only. | Only if an external network is used | **Yes** — pool funding, CPM source, who pays |
| External ad network (AdSense/AdMob/etc.) | **No.** `AdminAdProviderConfig` explicitly "only RECORDS configuration" | **Yes** | Yes (account approval, policy) |
| Brand deals / sponsored content (`brand_campaign`, `sponsored_content`) | **No** — enum only | No | Yes |
| Platform programs / bonuses (`platform_program`) | **Only via manual admin adjustment** | No | Yes — budget |
| Marketplace sales | **Yes** (orders/payments/escrow-style flows; server verification missing) | Payment gateways (SSLCommerz, bKash, Nagad, Stripe — not active) | Fees/commission |
| Paid verification, post boosts, ad packages (platform income) | **Yes** (UI + admin) | Gateways | Pricing |
| Subscriptions / tips / gifts / paid content | **No** | Gateways | Yes |

**Nothing here may be shown to creators as earnings unless a real, recorded revenue event exists.** The present UI mostly follows that rule (it shows estimated vs confirmed and states that no income is promised); the Blueprint keeps it.

---

## 7. Admin panel audit

Single admin SPA, 22 modules, gated per role by `ADMIN_ROLE_DEFINITIONS` (`admin/src/lib/adminRbac.ts`). There is **no separate Super Admin panel**; Super Admin is a role with all modules.

| Required control | Module(s) | Assessment |
|---|---|---|
| Members, restrictions | `users` | Present. List capped at 80 (ADM-01). |
| Posts, videos, Reels | `content`, `smart_video` | Present. |
| **Stories** | `content` → Stories tab (`AdminContentSection.tsx` L176; remove / restore / delete) | **Present** (corrected after verification). List capped at 40 (ADM-01); no viewer/report drill-down confirmed. |
| Reports / moderation | `reports` | Present; cap 60. |
| Monetization applications | `monetization` → Applications | Present; unsafe fallback (MON-01); cap 60. |
| Creator earnings | `monetization` → Earnings ledger | Present; manual adjust is client-written on Spark. |
| Withdrawal requests | `finance` → Payouts | Present; correctly refuses without server. |
| Platform settings | `platform_settings` | Present. |
| Media storage / API providers | `storage_recovery`, `api_management` | Present; large (1,545 / 681 lines). |
| Messenger & calling | `messenger_calling` | Present. |
| Notifications | `notifications` ("User Notices") | Present. |
| Roles / permissions | `admin_roles` | Present; role names must match rules (absent). |
| Analytics | `overview` charts | **Thin** — no dedicated analytics module; no retention/creator cohorts. |
| System logs | `audit_logs` | Present; cap 80, no search/export confirmed. |
| **Monetization eligibility rule builder** | — | **Missing** |
| **Creator wallet / balances view** | — | **Missing** (only ledger rows) |
| **Fraud / fake-engagement review queue** | — | **Missing** |
| **Revenue-source status & funding** | — | **Missing** |
| Eligibility snapshot at review time | — | **Missing** |
| Payout provider automation / reconciliation | — | **Missing** (manual transfer + reference ID by design) |

Controls that do not do what they advertise on Spark: payout Processing/Paid (refuses — honest), creator Withdraw (refuses — honest). Controls that appear to work but are unsafe: see MON-01.

---

## 8. Security and privacy findings (summary)

Positives verified in code: Firebase ID-token verification with project/issuer checks; test-token path disabled in production; paid-provider approval taken from server env, not request body; `FeatureRoute`/`ProtectedRoute` on client; `NotificationsPage` only follows same-origin paths; payout request has **no** client fallback; card numbers explicitly not stored (`saveCreatorPayoutProfile` stores a masked identifier only).

Findings: SEC-01 (rules absent), SEC-02 (relay), SEC-03 (bootstrap e-mail), SEC-04 (client-written notifications), SEC-05 (no revocation), SEC-06 (SSRF surface), SEC-07 (no CSP), SEC-08 (health/limiter), MON-01 (money writes), UP-01/AD-01 (fake engagement). Per repo docs, public `users` documents are readable by guests by design; private fields moved to `userPrivate` — **NOT VERIFIED** without rules.

`payoutProfile` stores `accountIdentifierMasked`, but the **full** account number is only in the request's `accountLabel` field (`submitCreatorPayoutRequest`) — handle as sensitive data in the server design (encrypt or restrict reads to finance roles).

---

## 9. Performance findings

- Admin one-shot load of 32 collection fetches, up to 1,930 documents (PERF-01).
- 91 `getDocs` sites; 12 files use `onSnapshot` (webrtcCalling 5, AuthContext 3, paidVerification 3, others 1–2) — modest; each must be unsubscribed (not individually verified).
- Large pages (2.5k lines) hinder code-splitting beyond route level; repo notes main chunks "Firebase ≈ 628 kB, admin ≈ 293 kB", **not reproduced here** (no build).
- Video: Spark guidance caps videos at ~35 MB; media goes to R2/B2/Supabase/Cloudinary adapters — range streaming covered by an executed test against a local fake.
- Counters: `viewsCount`, `likesCount` increments depend on functions or client writes → expect drift (MON-04).
- Cost risks on Spark: admin load, `fetchLiveFollowCounts` per studio visit, per-user live verified-badge listeners (docs: shared listener with fallback).

---

## 10. Database and API recommendations (summary; detail in Blueprint)

1. Add server-owned collections: `monetizationRules`, `eligibilitySnapshots`, `creatorWallets`, `ledgerEntries` (append-only, double-entry style), `engagementEvents` (server-validated), `fraudSignals`, `monetizationPolicyVersions`.
2. Keep one money writer: a server transaction API. Remove browser fallbacks.
3. Replace `likesCount`/`viewsCount` client increments with server aggregation (Functions on Blaze, or the existing Node backend with Admin SDK).
4. Paginate every admin query with a status-first index; ship `firestore.indexes.json` with the repo.
5. Single `buildShareUrl()`; add `/post/:id`.
6. Move shared code to a workspace package.

---

## 11. Design / UX audit (static — no rendering performed)

All visual statements are from source reading; **no screenshots or device checks were possible**.

| Section | Observation | Recommendation |
|---|---|---|
| A. Header (`AppShell.tsx`) | Search, Messenger, Notifications, avatar/menu with badges; auth-gated actions open the auth modal. | Verify icon sizes against a 16–18 px spec; unify badge component. |
| B. Left sidebar | Data-driven from `platformSettings`; Creator Studio entry only when enabled; Advertise and Settings are separate links below the main list. One flat list of ~10 items. | Group by Explore / Create & Earn / You; collapse to icons at narrower desktop widths. |
| C. Right sidebar | Friend suggestions/PYMK components exist. | Cap height; lazy-load; skeletons exist (`Skeletons.tsx`). |
| D. Mobile bottom nav | 7 links (Discover, Reels, Saved, Communities, Notifications, Market, Profile) plus a Create button in `AppShell.tsx` L500–605 — too many for a thumb-reach bar. | Limit to 5 (Home, Reels, Create, Messages, Profile); move the rest to a "More" sheet. |
| E–F. Feed / Post cards | `PostCard.tsx` is 1,591 lines; layouts (classic/columns/frame) and text themes exist. | Split into Header/Media/Actions/Comments; fix reaction-count source (§4). |
| G. Reaction menu | Press-and-hold menu with sounds; optimistic with rollback. | Add reduced-motion and a visible keyboard path. |
| H. Comments | Popup + page; soft delete/restore. | Ensure same behaviour in sheet and page (two implementations: `CommentsPage`, `PostCard` inline, `ReelCommentsPanel`). |
| I–J. Stories / Reels | Rich; reel fit/trim tests exist. | Needs device testing for safe areas and gestures. |
| K. Messenger | 2,651-line page; per-conversation accents. | Split; test virtualised message list. |
| L–M. Profile / Notifications | Profile is 2,541 lines. | Split tabs into routes. |
| N. Creator Studio | 7 tabs (overview, earnings, performance, eligibility, applications, payments, guidelines). | Merge to 5; lead with "Eligibility & revenue status". |
| O. Admin | Left nav grouped in 5 sections, 22 items. | Add global search, saved filters, pending-work inbox. |
| Theme | Light default; 1,365 `dark:` variants; literal hex colors leak. | Token-ise `#F3F6FA`, success/danger colors; audit contrast. |

---

## 12. Mobile responsiveness findings

Static only: the shell uses a bottom nav and `useVisualViewport`/`useMediaQuery` hooks, modals use fixed insets, and the sidebar is data-driven. **NOT VERIFIED** on any device. Priority checks for the QA phase: bottom-nav overlap with the create FAB; keyboard covering Messenger input (hook exists); 100vh vs dynamic viewport in Reels/Stories; admin SPA on phones (tables with 60+ rows, no virtualisation).

---

## 13. Prioritised roadmap (condensed — full version in the Blueprint)

| Step | Work | Gate |
|---|---|---|
| R0 | Bring rules/functions/indexes into the repo; install deps; run lint, build, rules, DOM tests | SEC-01 |
| R1 | Freeze money fallbacks (read-only) | MON-01 |
| R2 | Shared package, drift check | ARC-01 |
| R3 | Monetization data model + admin rule builder | MON-02/03 |
| R4 | Server evaluator, snapshots, ledger | MON-04/07 |
| R5 | Creator Studio status/eligibility UI; fail-closed policy | MON-05/06 |
| R6 | Fraud signals + review queue | UP-01, AD-01 |
| R7 | Payouts (manual-reference first) | BD-1 |
| R8 | Admin pagination/IA, security hardening, UI polish | ADM-01, SEC-02…08 |

---

## 14. Remaining limitations of this audit

- No code was executed except the offline tests in §2; **no feature was verified by running the app**.
- Rules, functions, indexes, storage rules, and the Cloudflare worker's runtime behaviour were not auditable.
- Large surfaces (Messenger, Stories, Reels composer, Communities, Marketplace checkout, Settings) were inventoried, not traced.
- Line numbers refer to the uploaded zip and may shift after edits.
