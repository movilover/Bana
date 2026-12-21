# Phase 03 Report — Earnings, ledger, wallet, withdrawals

## Delivered
| Requirement | Result | Evidence |
|---|---|---|
| Only genuine, configured revenue sources | **Built**: 6 source keys, all OFF; active only with enabled + % + currency + funding confirmed; admin panel **Revenue Sources**; fail-closed read | `creatorLedger.ts`, `revenueSources.ts`, `AdminRevenueSourcesPanel.tsx`; tests PASS |
| No invented percentage / income | **Done**: removed default 55/45; Studio shows "not enabled" text | static guard PASS |
| Auditable ledger | **Contract built & tested** (append-only entries, idempotency keys, integer minor units, reconciliation) | 15 tests PASS |
| Wallet | **Derived** from ledger (estimated, pending, confirmed, reserved, paid, available ≥ 0) | tests PASS |
| Withdrawals | **Rules built & tested**: minimum must be configured, methods enabled, no over-balance, no double-spend, one open request, strict state machine, reserve/paid/release entries | tests PASS |
| Remove unsafe browser money writes (MON-01) | **Done**: earnings adjust, ad-deposit credit, marketplace verify/refund now fail closed ("Nothing was changed"); application review fallback is one atomic batch (status/role only, no money) | static guard test + diff; **runtime not executed** |
| Withdraw button honest | **Done**: disabled with explanation until minimum payout and methods are configured | typecheck only |

## NOT done / BLOCKED (cannot be done without a trusted server)
- **Creating earnings, reserving payouts, processing payouts** must run on a server with the Admin SDK (Cloud Functions on Blaze, or an approved alternative). `creatorLedger.ts` is the tested contract for it; **no server writer exists in this package**, so nothing generates earnings. This is deliberate: no fabricated earnings.
- Real payout transfers / payment gateways: not activated, no credentials (by design).
- Existing admin screens that rely on Cloud Functions now refuse instead of writing when the function is unavailable (behaviour change on Spark: admins can no longer credit money from the browser — intended).
- Firestore rules for new collections: proposal only (`proposed_server/firestore.rules.monetization.proposed`), **not run**.

## Tests
`creator-ledger.logic.test.mjs` 15/15 PASS; `npm run test:verification` 119 pass / 0 fail / 5 skipped; strict `tsc` on `creatorLedger.ts` PASS; stub harness 0 new errors. DOM/emulator: NOT TESTED.

## Files
Added: `src/lib/{creatorLedger,revenueSources}.ts` (+admin copies), `AdminRevenueSourcesPanel.tsx`, test. Modified: `AdminMonetizationAdsFinanceSection.tsx`, `CreatorStudioPage.tsx`, `package.json` (test list), proposed rules file.
