# Phase 07 Report — Messenger, calls

## Changed
- **Backend relay hardening (SEC-02, partial):** `backend/src/services/relayGuard.ts` + `routes/messages.ts`: recipients validated, de-duplicated, self removed, capped at 50; message `type` constrained. Empty recipient list returns the same JSON shape as before (`relayed:false`). Tests `relay-guard.logic.test.mjs` 3/3 PASS; strict `tsc` PASS.
## BLOCKED
- **Participant check** (sender must belong to the conversation) cannot be enforced: membership lives in Firestore and the backend has no Admin SDK or participants table (no such table in `database/supabase/migrations`). Needs Firestore Admin access or a participants mirror.
- Real calls: STUN-only; TURN/SFU credentials absent. Calls are **not** claimed to work across restrictive networks. Backend tests could not run (`ws` not installed).
## NOT VERIFIED
Messenger UI flows (2,651-line page), voice messages, media sending: not exercised.

## Tests
See `docs/BANA_FINAL_QA_MATRIX.md`. Stubbed typecheck: 0 new errors vs original. Browser/emulator tests: **NOT TESTED**.
