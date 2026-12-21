# Phase 04 Report — Feed, posts, media, reactions, comments, shares, privacy, pagination, moderation

## Changed
- **Share links honour the deployment base path** (NAV-01): new `src/lib/shareUrl.ts` (`buildShareUrl`) used by `ReelsPage.tsx` (copy-link) and `ShareToMessengerModal.tsx` (story/reel/profile links). Previously Reel/profile links omitted the base path and broke on sub-path hosting (e.g. GitHub Pages). Tests: `share-url.logic.test.mjs` 4/4 PASS.
## Inspected, NOT changed (reason)
| Item | Finding | Status |
|---|---|---|
| Reaction counts | `PostCard.tsx` writes `postLikes/{post}_{uid}` and rolls back UI on error, but never updates `posts.likesCount`; stored totals depend on a Cloud Function | **BLOCKED** (needs server counters) |
| Post permalink `/post/:id` | No such route; sharing a post shares the author's profile | **NOT IMPLEMENTED** (new page + route; not testable without a browser). Spec: route + `PostDetailPage` reading one post with privacy check |
| Duplicate-upload detection | Fingerprint is `name:size:lastModified`, in-flight only (`uploadTracker.ts`). SHA-256 exists in `mediaUtils.ts` but is not stored on posts | **NOT IMPLEMENTED** (needs a persisted `contentHash` field + rules). The Phase 02 counter already ignores duplicate hashes once the field exists |
| Pagination / moderation | 91 `getDocs` call sites not individually verified for `limit()`; admin content tab has remove/restore/delete | **NOT VERIFIED** |
| Comments/replies | create path traced earlier (`createHardenedComment`); replies/privacy not exercised | **NOT TESTED** (browser) |

## Tests
See `docs/BANA_FINAL_QA_MATRIX.md`. Stubbed typecheck: 0 new errors vs original. Browser/emulator tests: **NOT TESTED**.
