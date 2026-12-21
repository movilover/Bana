# BANA Security Changelog (this run)

## `firestore.rules` (2,423 → 2,545 lines)
| Change | Why | Risk / notes |
|---|---|---|
| **+ `canViewHighlight(data)`** helper (owner / public / followers / friends, blocks respected) | Highlights audience on reads | Reuses existing `pairBlocked`, `areFriends`, `userFollows` pattern |
| **+ `match /storyHighlights/{id}`**: create requires owner, `visibility == 'only_me'`, ≤100 items, key allow-list; update owner-only, content change must reset audience to `only_me`, order-only change allowed; delete owner/mod | A client can never publish or widen a Highlight's audience; the server trigger computes it from real Stories | Non-owner list queries must constrain `visibility` (client does). Highlights stay owner-only until the function runs |
| **+ `match /commentDislikes/{id}`** (mirrors `commentLikes`, deterministic id `commentId_uid`) | Collection had **no rule** → Reels comment Dislike was silently denied | |
| **+ `monetizationRuleSets/{current}`**: read signed-in; create/update only Super/Finance Admin, `version == existing + 1`, key allow-list, `updatedAt == request.time`; no delete | Admin-configured eligibility must be tamper-proof and versioned | |
| **+ `monetizationRuleSetHistory/{vN}`**: staff read/create, id must equal `v` + version, reason 3–500 chars, immutable | Audit trail | |
| **+ `eligibilitySnapshots/{id}`**: owner/staff read, **no client writes** | Server-written evidence | |
| **+ `revenueSourceHistory/{id}`**: staff read/create, immutable | Audit trail for revenue-source config | |
| **Notifications create** now also requires: `recipientId` valid id, `type` ∈ known list, title ≤200, body ≤500, `linkUrl` in-app path (`^/[^/].*`), `!pairBlocked(actor, recipient)` | Anti-spoofing / anti-phishing (no off-site links, no unknown kinds, no notifying across blocks) | Verified against every client writer's payload shape by code reading (all link paths start with `/`); **needs emulator run** |
| Unchanged on purpose | stories read (S1), isAdmin breadth (S3), staff money writes (S4), public `adminSettings` (S5), bootstrap e-mail (S2) | see `BANA_SECURITY_MERGE_PLAN.md` |

## `functions/src/index.ts`
| Change | Why |
|---|---|
| `loadMonetizationPolicyServer`: `monetizationEnabled` now `=== true` (was ON unless explicitly false); creator share default 0 (was **55**); platform share 0 (was 45); min followers 0 (was 1000); min payout 0 (was **10**); ad pool CPM 0 (was **1.25**); regions `['Global']`; + `revenueShareEnabled`, `programEnabled`, `ruleSet` | A missing config must mean OFF, not invented money values |
| `evaluateCreatorEligibility` / `submitMonetizationApplication`: when an admin rule set is published, eligibility is computed **by the server from DB records** (`monetizationMetrics.ts`), snapshot stored in `eligibilitySnapshots`; `unknown` never passes | Client-computed or follower-only eligibility is no longer authoritative |
| `requestCreatorPayout`: refuses until admin configures `minPayoutUsd > 0` ("Withdrawals are not enabled yet") | Payout OFF by default |
| `recordQualifiedContentView`: estimated earnings only if program enabled **and** `revenueShareEnabled` **and** share > 0 **and** CPM > 0 | No fabricated earnings |
| **+ `onHighlightWritten`** trigger + server-only `highlightAudit/{id}` | Re-reads each Story with Admin SDK, drops other people's/removed stories, replaces client-supplied media fields with the real ones, sets audience = strictest story audience, loop-safe |

## Backend (`backend/`)
| Change | Why |
|---|---|
| `/api/messages/relay` **disabled by default** (`MESSAGE_RELAY_ENABLED=false`, HTTP 503); input guard retained when enabled | The Node backend cannot verify conversation membership (no Firestore Admin access); client does not use this endpoint |

## Migration / rollback
- All changes are additive; no document is rewritten. New collections: `monetizationRuleSets`, `monetizationRuleSetHistory`, `eligibilitySnapshots`, `revenueSourceHistory`, `storyHighlights`, `highlightAudit`.
- Rollback rules: redeploy the previous `firestore.rules` (Firebase Console → Firestore → Rules → history). Rollback functions: `firebase deploy --only functions` from the previous tag, or delete `onHighlightWritten`. New collections can stay unused.
