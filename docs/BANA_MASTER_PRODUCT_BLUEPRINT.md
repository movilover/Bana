# BANA — Master Product Blueprint

Companion to `docs/BANA_COMPLETE_PLATFORM_AUDIT.md` (issue IDs such as `MON-01` refer to it).
**Status: design only.** Nothing here has been implemented, deployed, or enabled. No paid service is assumed.

---

## 1. Principles

1. **Preserve what exists.** Extend the current React 19 + Firebase + admin-SPA architecture; do not rewrite.
2. **Admin-defined, not hard-coded.** No fixed monetization "phases". Every threshold lives in admin-editable data; every example number in this document is an *example*, not a default.
3. **Server decides money.** Browsers may *request*; only a trusted server writes eligibility, earnings, wallet, and payout state.
4. **Evidence or nothing.** Eligibility uses counts the server derived from source records. If a metric cannot be computed, the rule reports **UNKNOWN** (never PASS).
5. **No invented income.** Earnings exist only as ledger entries tied to a real revenue event. Revenue sources that do not exist are shown as "not available".
6. **Fail closed.** Unreadable policy, missing function, or failed write ⇒ feature unavailable, not "on with defaults".
7. **Append-only finance.** Corrections are new entries; history is never rewritten.

---

## 2. Target architecture (incremental)

```
Browser (user app)  ──► Firestore (reads, own-content writes, requests only)
Browser (admin SPA) ──► Firestore (config reads) + Callable/HTTP "Money API" (all privileged writes)
                         │
                         ▼
                 Trusted server: Cloud Functions (Blaze) OR existing Node backend using Admin SDK
                 • evaluateEligibility    • reviewApplication
                 • recordEngagement       • computeEarnings / closePeriod
                 • requestPayout          • processPayout   • adjustLedger
                 │
                 ▼
        Firestore (server-only collections) + optional Supabase/Postgres ledger mirror
```

**Business decision BD-1 (blocks R4+):** run the Money API on Firebase **Blaze** (Cloud Functions) or on the existing Node backend (`backend/`) hosted elsewhere. Spark cannot host trusted server code. *Do not enable billing without an explicit owner decision;* the engine can be built and tested entirely on the emulator first.

**Shared code:** create `packages/shared` (types, rule evaluator core, money math) imported by `src/`, `admin/src/`, and the server. Add a CI check that fails if the 35 currently duplicated files drift (ARC-01).

---

## 3. Revenue sources (what may feed creator earnings)

Each source is a row in `revenueSources` managed by the admin, with a **status** the Studio displays truthfully.

| Source key | Today | Prerequisite to go live | Business decision |
|---|---|---|---|
| `platform_program` (manual bonus/grant) | Possible via admin adjustment (unsafe path) | Ledger API (R4) | Budget and criteria |
| `sponsored_campaign_share` (share of advertiser spend served on creator content) | Campaigns, wallets, impressions exist; **no attribution to creators, spend settlement server-side missing** | Server ad delivery + per-content attribution | **BD-2:** is any advertiser spend shared? What %? |
| `external_ad_network` | Config placeholder only (`AdminAdProviderConfig`) | Provider contract, SDK integration, policy compliance | **BD-3:** which provider |
| `brand_deal` | Enum only | Deal records + approval | Process |
| `subscription` / `tips` / `paid_content` | Not present | Payment gateway + product design | **BD-4** |

Rules: a source is `inactive` until the admin sets it `active` **and** its prerequisites report ready; the Studio then shows per-source status ("Not available", "Collecting data", "Active"). No source ⇒ earnings are $0 and the Studio says why.

---

## 4. Admin-configurable monetization engine (next phase target)

### 4.1 Data model

```ts
// monetizationPrograms/{programId}   (one active at a time; versioned)
interface MonetizationProgram {
  id: string;
  enabled: boolean;                 // master ON/OFF
  version: number;                  // bumped on every publish
  status: 'draft' | 'published' | 'archived';
  rules: EligibilityRule[];         // fully admin-defined
  evaluation: {
    mode: 'all_required' | 'weighted' | 'any_of_groups';
    recheckIntervalHours: number;   // admin-set
    graceDays: number;              // admin-set; 0 allowed
  };
  applicationRequired: boolean;     // false ⇒ auto-enrol when eligible
  manualReviewRequired: boolean;
  payout: { minimumUsd: number; methods: string[]; holdDays: number; frequency: 'on_request' | 'monthly' };
  revenueSplit: Record<RevenueSourceKey, { creatorPct: number; active: boolean }>;
  copy: { summary: string; terms: string };
  publishedBy?: string; publishedAt?: Timestamp; reason: string;
}

interface EligibilityRule {
  id: string;
  label: string;                    // shown to creators
  metric: MetricKey;                // from the catalog below
  operator: '>=' | '<=' | '==' | 'in' | 'is_true';
  threshold: number | string[] | boolean;
  window?: { type: 'lifetime' | 'rolling_days'; days?: number };
  enabled: boolean;                 // admin can switch any rule off
  required: boolean;                // required vs. contributes to score
  weight?: number;
}
```

`eligibilitySnapshots/{uid}_{programVersion}_{ts}` stores, per rule: `{ruleId, observed, threshold, result: 'pass'|'fail'|'unknown', computedAt, sources}`. The admin sees the snapshot **at the moment of review**.

### 4.2 Metric catalog (every item below must be server-derivable from real records)

| MetricKey | Source of truth | Counting rules |
|---|---|---|
| `followers` | `userFollows` where `followingId == uid` (field `followerId` = the follower) | Exclude blocked, suspended/banned, and accounts flagged by fraud signals |
| `posts_normal` | `posts` where `authorId==uid`, `type in [text, image, gallery]` (other types — voice, poll, shared — to be decided by the admin definition of "normal post"), `status=='published'`, `visibility=='public'` | Excludes removed/draft; optional dedupe by `contentHash` |
| `videos_uploaded` | `posts` type `video` (same filters) | Requires stored duration > 0 |
| `reels` | `reels` where `authorId==uid`, `status=='active'`, public | |
| `stories` | `stories` incl. archived (`status in [active, expired, archived]`) | Stories expire after 24 h; count **posted**, not currently visible (needs the `storyBackups`/archive record) |
| `account_age_days` | `users.createdAt` | |
| `qualified_views` | server-validated `engagementEvents` | See 4.4; never `viewsCount` client counters |
| `engagement_rate` / `engagements_total` | server-validated reactions, comments, shares by **distinct, non-self, non-flagged** users | Window configurable |
| `original_content_pct` | `contentHash` uniqueness + admin/reporter flags (copyright, duplicate) | Admin chooses the definition; "unknown" if unmeasured |
| `account_standing` | `accountStatus`, active strikes, open restrictions | |
| `email_verified`, `adult`, `region` | Auth token / `userPrivate` | Existing toggles become ordinary rules |

Any other metric the admin wants needs a new catalog entry (code change) — the **thresholds** are all data; the **meaning** of each metric is code-defined and documented, so admins cannot create rules the platform cannot compute.

### 4.3 Evaluation algorithm (server)

1. Load the published program; if `enabled == false` ⇒ return `{status:'program_off'}`.
2. For each enabled rule compute `observed` from source documents (count queries with `getCountFromServer` where possible to limit cost).
3. Result per rule: `pass`, `fail`, or `unknown` (metric unavailable/stale). `unknown` on a required rule ⇒ overall `unknown`, never `eligible`.
4. Overall status per `evaluation.mode`.
5. Persist a snapshot; update `creatorEligibility/{uid}` (server-only).
6. Re-run on schedule (`recheckIntervalHours`), on application submit, and on admin review.
7. Policy edits create a **new version**; existing earnings keep the version they were computed under (already the repo's design intent).

### 4.4 Engagement and fraud foundations

Because client counters are untrusted (repo docs, `PostCard.tsx`), the engine requires a server-validated event stream:

- `engagementEvents` written **only** by the server (or by rules-constrained client writes that the server later validates): `{viewerUid|anon-hash, contentId, creatorUid, type, watchMs, deviceHash, ipHash, createdAt}`.
- **Qualified view** = admin-configured minimum watch seconds, one per viewer/content/day, viewer not the creator, viewer account age/standing ≥ admin thresholds.
- **Fraud signals** (`fraudSignals/{id}`): self-engagement, reciprocal engagement rings, burst followers, same device/IP clusters, view-to-watch-time anomalies, duplicate-content (`contentHash`), new-account follower spikes. Each signal has a severity and an admin-set effect: *ignore event*, *hold earnings*, *suspend eligibility*.
- Nothing is auto-punitive without review for the first release: signals feed a **review queue**; admins confirm.
- Privacy: hash IPs/devices, retain for an admin-set window, no message content or private-community data (consistent with existing limits in `KNOWN_LIMITATIONS.md`).

### 4.5 Application lifecycle

`not_eligible → eligible → applied → (needs_info ↔ applied) → approved | rejected → (suspended ↔ approved) | appealed`

- Apply requires the latest snapshot to be `eligible` (server-checked, not just `eligibleToApply` in the browser).
- Approval is a server transaction that: re-evaluates, stores the snapshot, sets `creatorEligibility`, creates `creatorWallets/{uid}`, writes `users.isCreator` (server-only field), and appends an audit record — all-or-nothing.
- Rejection requires a reason template; appeals reopen with a new snapshot.

### 4.6 Wallet, ledger, earnings

- `ledgerEntries/{id}` — append-only, server-written: `{uid, type, sourceKey, amountMinor, currency, status, programVersion, refType, refId, idempotencyKey, createdAt}`. Amounts in **integer minor units**, not floats (current code sums floats with `toFixed`).
- Status flow: `estimated → pending (hold) → confirmed → paid | reversed`. Only `confirmed` counts toward withdrawable balance.
- `creatorWallets/{uid}` is a **derived cache** (available, pending, reserved, paid) rebuilt from the ledger; never edited directly.
- Period close job turns estimated events into pending entries after `holdDays`; fraud holds can freeze entries.
- Currency: store the platform currency; the BDT/USD display conversion rate must be admin-set and recorded on each entry (current code is USD-only with BDT hints).

### 4.7 Withdrawals

- `payoutRequests` created only through `requestPayout` (server): re-computes balance, enforces `minimumUsd`, one open request per method, verified payout profile, cooling-off after profile change.
- Admin states: `pending → approved → processing → paid | rejected`, each with a reference ID and reason; `paid` writes the ledger debit in the same transaction.
- First release stays **manual transfer + reference** (bKash/Nagad/bank) as today — *no gateway integration, no paid service activated*.
- Sensitive account data: store full identifiers only server-side, readable by finance roles; creators see masked values (fixes the `accountLabel` exposure noted in the audit).

### 4.8 Policy history

`monetizationProgramVersions/{programId}_{version}` immutable snapshots + `policyChangeHistory` entry written **in the same transaction** as the publish (MON-07). Reason required; diff shown; rollback = publish an older version as a new version.

### 4.9 Creator-facing behaviour

- Studio opens on **"Monetization status"**: per-rule progress bars (pass/fail/unknown), last checked time, revenue-source status, next action.
- If the program is off or the policy cannot be read: "Monetization is not available right now" — no thresholds invented (MON-06).
- Earnings tab shows ledger rows with source and status; estimated figures are labelled estimates and excluded from balance.

---

## 5. Admin experience target

**Information architecture** (keeping the existing 22 modules, regrouped):

| Group | Modules |
|---|---|
| Inbox (new) | Pending work across applications, payouts, reports, verifications, fraud queue, ad reviews — counts from server aggregates |
| People & Safety | Users, Verifications, Reports, Fraud review (new) |
| Content | Posts & videos, Reels, Stories (exists as a tab in Content; give it filters, reports and pagination), Hashtags, Communities, Smart Video |
| Creator economy | **Monetization Program (rule builder)**, Applications, Eligibility snapshots, Creator wallets, Earnings ledger, Payouts, Revenue sources, Policy history |
| Commerce & Ads | Marketplace, Ads Manager, Boosts/packages |
| Platform | Settings, Storage & Recovery, API & Providers, Messenger & Calling, User notices |
| Administration | Staff & RBAC, Audit logs (searchable, exportable), Analytics (new) |

**Requirements:** cursor pagination and server-side filters everywhere (ADM-01); status-first indexes; every money/privilege action requires a reason and writes an audit record; destructive actions use `ConfirmDialog`; role/permission matrix lives in `packages/shared` and is enforced identically in rules/functions; one Super Admin dashboard section for staff and recovery instead of a separate panel.

---

## 6. UI/UX direction (to be applied later, after logic is safe)

- **Tokens first:** replace literal hex colours (`#F3F6FA`, `#31A24C`, `#F02849`, `#0b1b4d`) with CSS variables; light = clean white surfaces, dark = deep neutral (not pure black) with checked contrast ≥ 4.5:1.
- **Icons:** Lucide only, 18 px in nav/headers, 16 px inline, 20 px primary actions; consistent 1.75 stroke.
- **Navigation:** mobile bottom bar limited to 5 (Home, Reels, Create, Messages, Profile); everything else under "More". Desktop left rail grouped (Explore / Create & Earn / You).
- **Components:** split the 1.5k–2.6k-line files (PostCard, Messenger, Profile) into feature folders; one comments implementation reused by feed, page and Reels.
- **Motion:** ≤200 ms transitions, honour `prefers-reduced-motion`.
- **Feedback:** skeletons on every list; explicit empty and error states with retry; toasts for completed actions.
- **Accessibility:** focus trap and Esc on all modals, labelled icon buttons (many exist already), keyboard path for the reaction menu.

---

## 7. Security and privacy requirements

1. Rules/functions/indexes in the repo with emulator tests as a CI gate (SEC-01).
2. Remove browser money fallbacks (MON-01); server-only collections: `ledgerEntries`, `creatorWallets`, `creatorEligibility`, `eligibilitySnapshots`, `engagementEvents`, `fraudSignals`, `payoutRequests` (create via API only).
3. Replace the bootstrap e-mail admin with claims + kill-switch retirement (SEC-03).
4. Messaging relay: membership check, recipient cap (SEC-02).
5. Server-generated notifications (SEC-04).
6. Token revocation checks and fresh-auth for finance actions (SEC-05).
7. URL allow-list for provider tests (SEC-06); CSP report-only → enforce (SEC-07).
8. App Check enabled for Firestore/Storage when keys are configured; restrict the Firebase web API key by referrer.
9. Data minimisation: no private content in ranking/fraud; documented retention; user-visible explanation of what is measured.

---

## 8. Database and API recommendations

| Area | Recommendation |
|---|---|
| Counters | Server aggregation (`likesCount`, `commentsCount`, `viewsCount`) — stop relying on client increments; use distributed counters if hot |
| Queries | Ship `firestore.indexes.json`; every list has `limit()` + cursor; admin queries filter by `status` first |
| IDs | Keep deterministic IDs for idempotency (already used for follows/likes/reports); add `idempotencyKey` to every ledger/payout write |
| Money | Integer minor units; single currency + recorded FX; append-only |
| Share links | `buildShareUrl()` honouring `BASE_URL`; add `/post/:id` |
| Content hashing | Store `contentHash` at upload for dedupe/originality (UP-01) |
| Observability | Structured logs for every privileged action; admin "system health" tile fed by server |
| Supabase | Optional ledger mirror only after migrations are executed against a real Postgres instance (never run so far) |

---

## 9. Implementation roadmap

| Step | Scope | Exit criteria |
|---|---|---|
| **R0** Baseline & verification | Add rules, storage rules, functions, indexes to repo; `npm ci`; run lint, build, DOM tests, backend tests, rules tests | All suites run; skipped parity tests execute; failures catalogued |
| **R1** Freeze unsafe money paths | Make admin money fallbacks read-only; fail closed on policy read (MON-01, MON-06) | No browser write to `creatorEarnings`, `financialTransactions`, wallets |
| **R2** Shared package + drift CI | `packages/shared` (types, cores); remove duplicates | CI green; no duplicated money logic |
| **R3** Program & rule builder (admin) | `monetizationPrograms`, rule editor, versioned publish, no hidden clamps (MON-03) | Admin can set any rule value incl. 0/off; history atomic |
| **R4** Server evaluator & ledger | Money API, snapshots, wallets, application lifecycle, idempotent ledger | Emulator tests per rule type and lifecycle |
| **R5** Creator Studio rework | Status-first UI, revenue-source status, honest empty states | Spark build shows "not available" correctly |
| **R6** Engagement & fraud | Event stream, qualified views, signals, review queue, content hash | Fraud scenarios unit-tested; false-positive review path |
| **R7** Payouts | Server-created requests, admin processing, reconciliation report | Balance can never go negative in tests |
| **R8** Admin IA, pagination, hardening | Inbox, paginated lists, SEC items, CSP | Pending items always reachable |
| **R9** UI polish & responsive QA | Tokens, nav, component splits, device testing | Checklist in §6 passes on real devices |

### Exact sequence of future prompts

| # | Prompt | Output |
|---|---|---|
| 02 | **Baseline verification & repo completion** — add missing rules/functions/indexes, install, run every suite, produce failing-test list; no feature changes | `docs/BASELINE_VERIFICATION.md` |
| 03 | **Safety freeze** — remove money fallbacks, fail-closed policy, atomic policy history, relay membership check | Tests for each |
| 04 | **Shared package & drift guard** | `packages/shared`, CI script |
| 05 | **Monetization Program data model + Admin rule builder** (the "Advanced Monetization Engine", part 1) | Admin UI + rules tests |
| 06 | **Server evaluator, snapshots, applications** (engine part 2) | Money API + emulator tests |
| 07 | **Ledger, wallet, payouts (manual transfer)** | Ledger tests incl. concurrency |
| 08 | **Creator Studio rework** | UI + DOM tests |
| 09 | **Engagement events & fraud review queue** | Fraud tests |
| 10 | **Admin IA, pagination, audit tooling** | Admin DOM tests |
| 11 | **Security hardening pack** (SEC-03…08, CSP, App Check) | Pen-test checklist |
| 12 | **UI/UX system pass** (tokens, nav, component splits, a11y) | Visual regression + device checklist |
| 13 | **Performance & cost pass** (query budgets, bundles, listeners) | Read-count report |
| 14 | **Release candidate QA** (E2E, backup/restore drill, rollback plan) | Sign-off report |

---

## 10. Readiness checklist for the next phase (Advanced Monetization Engine)

| Item | State |
|---|---|
| Audit and blueprint documents | ✅ created (this phase) |
| Rules/functions/indexes in the repo | ❌ **missing — blocks Prompt 05/06** |
| Dependencies installed, build and type-check passing | ❌ not run (no network in this environment) |
| Emulator-based rules tests runnable | ❌ |
| Decision BD-1 (server host: Blaze vs Node backend) | ❌ open |
| Decisions BD-2/3/4 (which revenue sources fund creators) | ❌ open — the engine can ship with all sources inactive |
| Metric definitions agreed (esp. "original content", "qualified view", "stories posted") | ⚠️ proposed in §4.2; owner to confirm |
| Currency/FX policy | ❌ open |
| Existing data preserved | ✅ nothing modified; all new collections are additive |

**Rollback principle for every later step:** additive collections and feature flags first; never migrate or delete existing documents without a dry-run script and a backup (existing `MIGRATION_AND_ROLLBACK.md` pattern).
