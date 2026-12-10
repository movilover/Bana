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

Update 5: design pass from the reference sheet
- Home (Design 1): dismissible Welcome card, "Stories / See all" section (cards stay rectangular; See all expands to a grid), composer row (avatar, pill, Photo, Video), then Smart Discovery.
- Story viewer (Design 2): bigger frame, author header, "N Views" + overlapping reaction chips, Reply... with send; the 7-reaction hold-to-react bar is unchanged.
- Profile (Design 2): blue cover, centred avatar with camera button, centred name/handle, action buttons, 4 stat columns, info list, About card, pill tabs. All buttons and logic unchanged.
- Calls (Design 2): navy gradient, blue-ring avatar, Decline / Mute ringtone / Accept. CallContext only gained silenceRingtone().

Update 6: Create Post (Design 1), profile cover/work info
- CreateModal: borderless "What's on your mind?" input, audience pill, Photo / Video / Poll / Voice tiles (tap again to go back to a plain post), "Add to your post" bar (emoji, feeling/activity, check-in). Posting, drafts, uploads, polls, voice and progress code unchanged. The Post/Photos/Video tab switcher is kept (screen-reader only).
- ProfilePage: "Cover" button on your own profile (opens the existing edit dialog), optional "Works at" field (saved only when changed).
- types/bana.ts: optional BanaUser.workplace.

Update 7: stories, profile, posts, notifications, home icons
- ReactionIcons.tsx: Facebook-style SVG reaction faces used in the story reaction bar, hold animation and chips. StoryViewersSheet.tsx: owner sees who viewed / reacted.
- ImageCropModal.tsx + ProfilePage: camera / Cover button opens the gallery directly, then crop (drag, zoom, pinch) and upload; no separate page.
- ProfilePage: Edit Profile / Creator Studio / Get Verified / Video analytics as a tidy grid; icons on tabs.
- PostCard: equal-width React / Comment / Share, Save as icon, Boost on its own row, time + audience icon in header.
- Notifications: shared notificationUi.tsx (colored type badges, New/Earlier, All/Unread), popup + page; new 'post' alerts to followers (socialGraph.notifyFollowersOfPost) expire after 24 h (expiresAt, hidden in lists and badge).
- AppShell: larger header icon buttons, refined bottom nav. AuthContext: only the unread counter ignores expired alerts.
