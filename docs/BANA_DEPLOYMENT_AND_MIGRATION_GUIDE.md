# Deployment, Migration and Rollback Guide

**Do not deploy this build to production until the checklist in section 1 is complete.** Nothing in this run deployed anything.

## 1. Before anything else
1. Restore the missing security files from your repository/backup into the project root: `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `functions/`, `security/`. See `docs/BANA_BLOCKER_MANIFEST.md`. Do not use `proposed_server/` as a substitute.
2. On a networked machine: `npm ci`, `npm --prefix admin ci`, `npm --prefix backend ci`.
3. Run the official checks: `npm run check` (lint, build, verification, backend, storage) and `npm run test:ui:dom`, `npm run test:admin:dom`. Fix anything the stubbed checks could not see.
4. Merge the relevant parts of `proposed_server/firestore.rules.monetization.proposed` into your real rules, mapping `isMonetizationAdmin()` to your existing admin predicate. Run the rules emulator tests. **Until these rules exist, the new collections are protected only by the admin UI.**
5. Take a full Firestore export and a copy of Storage before any release (Firebase console or `gcloud firestore export`).

## 2. What changes in data (all additive)
| Collection / doc | New? | Notes |
|---|---|---|
| `monetizationRuleSets/current`, `monetizationRuleSetHistory/v{n}` | new | Created only when an admin publishes. Until then the legacy policy is converted in memory (not written). |
| `adminSettings/revenueSources`, `revenueSourceHistory/*` | new | All sources OFF until an admin configures them. |
| `monetizationPolicies/default` | existing | Optional new field `revenueShareEnabled`. Existing stored `creatorSharePct` is ignored for display until an admin enables revenue share. |
| `policyChangeHistory` | existing | Now written inside the policy transaction. |
No documents are deleted or rewritten by the app on upgrade. No migration script is required.

## 3. Behaviour changes operators must know
- A fresh/unreadable policy is **OFF** (was ON with a hard-coded 1,000-follower rule and 55/45 split).
- Revenue sharing is OFF until enabled; Withdraw is disabled until a minimum payout and methods are set.
- Without Cloud Functions the admin panel **no longer** credits earnings, ad deposits or marketplace payments from the browser; it shows a refusal message.
- Approving/restoring a creator application requires a reviewer note.

## 4. Suggested rollout order
1. Deploy the **rules** (with emulator tests passing) to staging.
2. Deploy hosting (user + admin) to staging; run through: Admin → Monetization → Eligibility Rules (publish), Revenue Sources, check a test member, Creator Studio progress.
3. Only then production. Keep monetization OFF until the first rule set is reviewed.

## 5. Rollback
- **Code:** redeploy the previous hosting build (Firebase Hosting keeps releases: `firebase hosting:rollback`, or redeploy the previous artifact).
- **Data:** new collections can stay (unused by the old build). The old build ignores `monetizationRuleSets`, `revenueSources`, and the optional policy field. If you must remove them, export first, then delete them manually in the console.
- **Rules:** restore the previous `firestore.rules` from version control.

## 6. Credentials
No secrets are included. Use the `.env.example` files as templates. Never commit `.env`, service-account JSON or provider keys.
