# BANA UI/UX redesign: Audio, Comments, Stories, Home, Reel editor

Scope: user website (`src/`) only. Auth, profiles, messaging, groups, marketplace, monetization, admin panel, Firebase config,
database schema and routes that already existed are untouched.

## Files
New: `src/pages/CommentsPage.tsx`, `src/components/reels/ReelTrimTimeline.tsx`, `src/lib/savedAudio.ts`
Edited: `App.tsx` (one new route), `PostCard.tsx` (Comment button opens the page), `StoryCarousel.tsx`, `DiscoverPage.tsx`,
`AudioPage.tsx`, `ReelUploadModal.tsx`, `ReelsPage.tsx`, `lib/comments.ts`, `lib/commentReactions.ts`, `types/bana.ts`

## Verification status (be aware)
The package had no `node_modules` and the build sandbox had no network, so `npm run build`, `npm run lint` (tsc) and the
vitest DOM tests could NOT be run. What was run: TypeScript syntax diagnostics on every touched file (clean), a semantic
check for undeclared / duplicate names (clean), and the existing `tests/verification` suite (81 pass, 0 fail, 5 skipped
because `firestore.rules` is not in the zip). Nothing was exercised in a browser or against Firebase.
Run `npm ci && npm run check && npm run test:ui:dom` before deploying.

## Firestore items to review (none were changed by this work)
`firestore.rules` was not in the zip, so rules could not be read.
1. Comment counters: `comments.ts` now also does `increment(±1)` on `posts/{id}.commentsCount` / `reels/{id}.commentsCount`
   (best effort, failure only logs a warning). If your rules block non-owners from changing counters, add the same
   counter-only exception you already use for `likesCount`.
2. Comment reaction totals are now counted from `commentLikes` (aggregation query), so they are correct even if the stored
   `comments.likesCount` increment is denied. Needs `list` read on `commentLikes` for signed-in users.
3. Trim writes two optional reel fields only when the user trims: `trimStartSeconds`, `trimEndSeconds`. If the `reels` create
   rule whitelists fields, add both (same as `audioId` / `audioSourceUrl`).

## Profile-setup popup removed
The "Complete Your BANA Profile" popup (`OnboardingModal`) no longer exists: its mount and import were removed from
`App.tsx` and `src/components/auth/OnboardingModal.tsx` was deleted. Nothing else referenced it. The auth context
(`needsOnboarding`, `completeOnboarding`, the `onboardingCompleted` field) is untouched, so accounts and data are unchanged;
profile name, username, bio and interests can still be edited from Settings / Profile.
