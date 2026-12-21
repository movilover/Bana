> **SUPERSEDED.** Written before the original security bundle was supplied. Statements that firestore.rules / storage.rules / indexes / functions are absent are no longer true. Current status: `docs/BANA_BLOCKERS_AND_OWNER_ACTIONS.md`, `docs/BANA_FINAL_RELEASE_REPORT.md`.

# Blocker manifest — items that cannot be created safely

| Missing item | Why it matters | Why it was NOT reconstructed | What is needed |
|---|---|---|---|
| `firestore.rules` | All authorization (who may write earnings, roles, notifications) | Production policy cannot be inferred; inventing it could lock out users or open data | Original file from `BANA_SECURITY_FIREBASE_FILES.zip` / repository |
| `storage.rules` | Media upload/read permissions | Same | Original file |
| `firestore.indexes.json` | Required composite indexes | Can be derived only partly from queries; wrong file can break deploys | Original file |
| `functions/` (Cloud Functions) | Server-side counters, earnings, payouts, reviews | Not rebuildable without the production logic; requires Blaze (paid) | Original source + explicit approval to use Blaze |
| `docs/SUPER_ADMIN_RECOVERY.md` (root) | Admin recovery procedure | Exists only as `admin/docs/SUPER_ADMIN_RECOVERY.md` | none (use that copy) |
| Dependencies (`node_modules`) | Official lint/build/DOM tests | No network in this environment | `npm ci` on a networked machine |
| Provider credentials (payments, ads, storage, TURN) | Real payments/calls | Must never be invented | Owner-supplied, via env only |

Affected flows marked **BLOCKED** in `docs/BANA_FINAL_QA_MATRIX.md`: server-authoritative counters, payouts, qualified-view recording, rules-dependent authorization, calling beyond STUN.
