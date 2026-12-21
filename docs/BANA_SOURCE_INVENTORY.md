# BANA Source Inventory (Prompt 01)

## Archives received (SHA-256 verified against `BANA_FILE_MANIFEST_SHA256.txt`: all 3 OK)
| Archive | Role | Finding |
|---|---|---|
| `BANA_SITE_CHECKPOINT_2_SOURCE.zip` | Latest supplied checkpoint | Contains the Master-Execution + remediation round 1 work. |
| **Current working tree** | **Newest verified source** | Superset of Checkpoint 2 (23 added files, 103 modified) — adds design tokens, Highlights, extra pagination (round 2) and now the merged security bundle. `BANA_FINAL_RELEASE.zip` (the file the screenshots mention) is this lineage; it was produced earlier in this same conversation, so it is genuinely available and was used as the base. |
| `BANA_SITE_FINAL_checked_REFERENCE.zip` | Reference only | Older: nothing exists only in it (0 files); not used to overwrite anything. |
| `BANA_SECURITY_FIREBASE_FILES_ORIGINAL.zip` | **Original security bundle (OLD)** | `firestore.rules` 2,423 lines, `storage.rules` 144, `firestore.indexes.json` (75 composite indexes), `functions/src/index.ts` 2,586 lines (44 exported functions/triggers), 12 emulator test files, migration + deploy scripts. Merged deliberately, not overwritten blindly (see `BANA_SECURITY_MERGE_PLAN.md`). |
| `reference_screenshots/` (3 PNG) | Status claims | Treated as claims; verified against source in the traceability matrix. |

## Component inventory (current tree, excluding `node_modules`)
| Area | Path | Files | Lines |
|---|---|---:|---:|
| User site (React 19 + Vite + Tailwind 4) | `src/` | 172 | 65,243 |
| Admin / Super Admin SPA (separate package) | `admin/src/` | 98 | 28,272 |
| Node backend (Express + WebSocket; calling, uploads, admin routes) | `backend/src/` | 15 | 1,971 |
| Cloud Functions (Firebase Admin; **from original bundle, modified**) | `functions/` | 6 | 6,239 |
| Workers (Cloudflare media broker) | `workers/` | 5 | 848 |
| Supabase SQL migrations | `database/` | 5 | 756 |
| Provider configs | `api-providers/` | 5 | 194 |
| Security docs | `security/` | 6 | 92 |
| Tests | `tests/` | 56 | 7,331 |
| Scripts / deployment | `scripts/`, `deployment/` | 15 | 771 |
| Docs | `docs/` | 50+ | 3,174+ |
| Firebase config | `firebase.json`, `.firebaserc`, `firestore.rules`, `firestore.indexes.json`, `storage.rules` | — | rules 2,545 lines |
Total ≈ 503 files in the tree.

## Duplicate / obsolete / conflicting items
- **35 library files are byte-identical copies between `src/lib` and `admin/src/lib`** (5 monetization/ledger libs are drift-guarded by tests; the rest are not). Recommended: extract a shared package.
- `proposed_server/` is **obsolete** (superseded by the merged rules/functions); retained as history and labelled.
- `FIRESTORE_RULES_ADDITIONS.txt`, `REMEDIATION_CHANGES.md`, `SECURITY_RULES_REPORT.md`: historical claims; now verifiable against the real rules (see merge plan).
- `functions` source is excluded from the root `tsconfig` (own package). `tests/security` is its own package (needs `@firebase/rules-unit-testing`).
- The Node backend and the Cloud Functions overlap in intent (messages/notifications/calling) — functions are the Firestore-aware side; backend has no Firestore Admin access.
