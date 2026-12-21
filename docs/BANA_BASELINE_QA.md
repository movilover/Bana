# Baseline QA (Prompt 01) — exact commands and outputs

Environment: Linux sandbox, Node (global), Java 21 present, **no network, no `node_modules`, no Firebase emulator/CLI, no browser**.

| Command | Baseline (start of this run, Checkpoint-lineage tree without rules) | After security merge (end of run) |
|---|---|---|
| `npm run test:verification` | 160 tests: 155 pass, 0 fail, **5 skipped** (rules file absent) | **170 tests: 170 pass, 0 fail, 0 skipped** (the 5 parity tests now run against the real `firestore.rules`; +10 static rules/functions checks) |
| `npm run test:providers` | 11/11 pass | 11/11 pass |
| `npm run test:storage` | 7/7 pass | 7/7 pass |
| `node scripts/verify-export.mjs` | 0 problems (29 required files) | 0 problems |
| `node scripts/validate-indexes.mjs` | n/a (file absent) | OK — 75 composite indexes, no duplicates |
| Secret-pattern scan | clean | clean |
| Stubbed-externals `tsc` (user 878 / admin 291 stub-noise baseline) | 0 new real errors | 0 new real errors |
| Functions `tsc --strict --noUnusedLocals` with stubs | n/a | 0 meaningful errors vs. original (only stub-namespace noise) |

NOT RUN (cannot run here): `npm ci` (3 packages), `npm run lint`, `npm run build`, `test:ui:dom`, `test:admin:dom`, `test:backend`, Firebase emulator rules tests (`npm run test:rules`), browser E2E, responsive/Light-Dark/accessibility checks, dependency audit. All are **NOT TESTED**.
