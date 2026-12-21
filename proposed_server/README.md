# proposed_server — PROPOSED, UNVERIFIED server-side files

**These are NOT the project's original `firestore.rules`, `storage.rules`, `functions/` or indexes.**
Those files were not part of the archive that was supplied, and nothing here claims to replace them.

What this folder is: a *proposal* derived from the client code's data model so that the next developer who
has the real security files can merge the relevant parts. Status of everything here: **NOT RUN, NOT TESTED
against Firebase** (no emulator, no dependencies and no network were available when it was written).

| File | Purpose | Verified? |
|---|---|---|
| `firestore.rules.monetization.proposed` | Rule *fragment* for the new Phase 02/03 collections only | No (not run in an emulator) |
| `functions/src/monetizationRules.ts` | Byte-identical copy of `src/lib/monetizationRules.ts` (pure rule engine) | Yes - drift-checked by `tests/verification/monetization-rules.logic.test.mjs` |
| `functions/src/evaluateCreatorEligibility.ts` | Server-authoritative evaluator using firebase-admin | No (never compiled or run) |

Never deploy these as-is. Map `isMonetizationAdmin()` to the real admin predicate used by your production rules.

> **Update:** the real security bundle was supplied and merged into the project root (`firestore.rules`, `storage.rules`,
> `firestore.indexes.json`, `functions/`). The rule fragments and evaluator in this folder are SUPERSEDED by those merged files and kept
> only as history. Do not deploy anything from `proposed_server/`.
