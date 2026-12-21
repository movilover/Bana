# Phase 01 Report — Audit re-verification

Status: **DONE (static + offline tests).** Full evidence matrix: `docs/BANA_AUDIT_VERIFICATION_REPORT.md`.

## Archive inventory (re-done for this run)
- 408 source files (+ docs). Hidden files present: `.gitignore`, `.firebaserc`, `.github/workflows/{ci-and-deploy,deploy-pages}.yml`, `.env.example` (root, admin, backend), `.dev.vars.example`.
- `.gitignore` excludes `node_modules`, builds, `.env*`, service-account/key files. It does **not** exclude rules/functions/indexes, so they were not dropped by ignore rules.
- A filesystem-wide search found **no** `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `functions/` or `security/`. Conclusion: **truly absent from the supplied archive** (docs say they ship in a separate `BANA_SECURITY_FIREBASE_FILES.zip`). Nothing was reconstructed or invented. See `docs/BANA_BLOCKER_MANIFEST.md`.
- Packaging scripts: `scripts/build-all.mjs`, `verify-export.mjs`, `github-deploy-helper.mjs`, `backup-manifest-cli.mjs`, `migrate-media-refs.mjs`.

## Baseline (before any edit)
- Tests: verification 81 pass / 0 fail / 5 skip; providers 11/11; storage 7/7.
- Not runnable here: `npm ci`, Vite build, official `tsc`, Vitest DOM, backend tests (no network / no node_modules).
- Substitute check used for every later phase: a **stubbed-externals `tsc` harness** (React/Firebase/lucide typed as `any`; `@/` aliases resolved). Baseline: 878 (user) / 291 (admin) stub-noise errors. Each phase must add **0 new** errors vs. the original archive. This catches syntax errors, undefined names and cross-module type breaks, but is **not** a substitute for the real `npm run lint`/`build`.

## Corrections
Two audit errors were corrected earlier (Stories tab exists in admin; live follow-count helper is also used by ProfilePage).
