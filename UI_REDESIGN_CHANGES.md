# BANA UI redesign: change log

New files: src/pages/CommentsPage.tsx, src/lib/commentLive.ts, tests/ui-dom/story-grouping.test.tsx
Edited: App.tsx (one route), PostCard.tsx, StoryCarousel.tsx, DiscoverPage.tsx, AudioPage.tsx, ReelUploadModal.tsx, ReelsPage.tsx (trim playback), types/bana.ts (two optional fields)
Not touched: auth, profiles, messaging, groups, marketplace, monetization, admin package, Firestore rules, schemas, backend.

Bug fixed: comment counts and comment-reaction totals reverted after refresh because the stored counters
(posts.commentsCount, comments.likesCount) are only maintained by Cloud Functions (not running on Spark). The comment and
reaction documents were saved, but the numbers shown came from the stale counters. The UI now counts the real documents.

Known limits: see the chat summary.

Update: the "Complete Your BANA Profile" onboarding popup was removed (OnboardingModal.tsx deleted, its render removed from App.tsx). No other file referenced it.

Update 3: Comments sheet + Story reactions
- ReelCommentsPanel restyled to the reference (white bottom sheet, drag handle, "Comments (N)" + close, Love/Reply/Delete row, reaction icon + count, rounded input with emoji, mic, blue send). Voice comments, dislike, report, emoji tray and swipe-to-close are unchanged. It now also serves feed videos (targetType="post", overlay).
- FullscreenVideoModal: its duplicate comment drawer was replaced by the same sheet (duplicate listeners removed).
- PostCard: Comment on a video post opens the sheet; other posts still open /comments/post/:id.
- Comment counts and per-comment reaction totals are read from the real saved documents (src/lib/commentLive.ts), so they survive refresh.
- Replies to a reply attach to the top-level comment.
- StoryReactionBar (new): 7 reactions, press-and-hold floating animation, saves one reaction per user to the existing postLikes document.
- ReelsPage: only the comment counter now uses the live count; the video player is untouched.

Update 4: photo comments sheet, feed autoplay, calling UI, call history in chat
- PostCard: Comment on any post (photo, text, video) opens the shared ReelCommentsPanel bottom sheet (targetType "post"); the /comments page is no longer linked. Feed autoplay now starts at 65% visible; only the phone's explicit Data Saver blocks it (3G guess removed); sound on/off button added.
- GlobalCallOverlay: Messenger-style incoming / outgoing / active call screens (UI only; WebRTC & signaling untouched) + "caller cancelled" notice.
- New CallCards.tsx + MessengerPage: each real call (calls collection) is shown as a card in the 1-to-1 chat (completed with duration, missed, cancelled, no answer, declined, failed) with Call back / Call again. No new documents, no migration.
