# রিপোর্ট — PROMPT 01 (Messenger), 02 (Upload/Story/Loading), 03 (Profile/Discover)

শুধু ইউজার ওয়েবসাইটে কাজ। অ্যাডমিন প্যানেল, Firebase rules/indexes/functions, Firebase কনফিগ, ব্যাকএন্ড, ডিপ্লয়: **অপরিবর্তিত**। কিছু পুশ বা ডিপ্লয় করা হয়নি।

## PROMPT 01 — Messenger
**পরিবর্তিত:** `src/pages/MessengerPage.tsx`, `src/lib/useVisualViewport.ts` (নতুন), `src/lib/connectivity.ts` (নতুন)।
- **কীবোর্ড সমস্যার কারণ ও সমাধান:** চ্যাটের উচ্চতা `100vh` ধরা ছিল (কীবোর্ড খুললে ছোট হয় না) এবং ইনপুটের ফন্ট 14px (iOS জুম করত)। এখন মোবাইলে মেসেঞ্জার পূর্ণ-স্ক্রিন (`visualViewport` উচ্চতা), ইনপুট 16px, `enterKeyHint=send`, নিচে safe-area। কীবোর্ড বন্ধ হলে লেআউট নিজে ফিরে আসে।
- **স্ক্রল:** নতুন মেসেজে শুধু তখনই নিচে যায় যখন আপনি নিচের কাছে আছেন বা নিজে পাঠিয়েছেন। "Load older" করলে পড়ার জায়গা ঠিক থাকে।
- **লিসেনার:** আগে প্রতিটি কনভার্সেশন আপডেটে মেসেজ লিসেনার নতুন করে বসত (`activeConv` ডিপেন্ডেন্সি)। এখন শুধু কনভার্সেশন/লিমিট বদলালে। Unread রিসেট আলাদা ইফেক্টে। পিয়ার প্রোফাইল রিড সর্বোচ্চ ১ মিনিটে একবার। আনমাউন্টে ক্লিনআপ।
- **Reply:** বাবলে লং-প্রেস (টাচ) / রাইট-ক্লিক → অ্যাকশন শিট → Reply। কম্পোজারের উপরে প্রিভিউ (ইমেজ=Photo, ভিডিও=Video, ভয়েস=Voice message), Cancel যায়। রিপ্লাই প্রিভিউতে ক্লিক করলে মূল মেসেজে স্ক্রল ও হাইলাইট।
- **Seen:** আগের Sent/Delivered/Seen আইকন + আমার সর্বশেষ পঠিত মেসেজের নিচে ছোট অবতার ও "Seen" (Settings-এর read receipts মানে)।
- **Actions:** Reply, Copy text, Edit (১৫ মিনিট), **Delete for me**, **Delete for everyone** (শুধু নিজের মেসেজ, নিশ্চিতকরণসহ), Report, মেসেজের সময়।
- **Delete for me:** সীমাবদ্ধতা — বর্তমান rules-এ অংশগ্রহণকারী অন্যের মেসেজে "deletedFor" লিখতে পারে না, তাই এটি **শুধু এই ডিভাইসে** লুকায় (লোকাল স্টোরেজ)। অন্য ডিভাইসে মেসেজ দেখা যাবে। সব ডিভাইসে চাইলে rules পরিবর্তন লাগবে (নিচে)।
- **Delete for everyone:** আগের মতোই, বিদ্যমান rules অনুযায়ী (`isDeleted:true`), নতুন কিছু না।
- **লোডিং/এরর:** স্কেলিটন, ১৫ সেকেন্ড টাইমআউট, "Retry", অফলাইন বার্তা, ইন্টারনেট ফিরলে অটো রিলোড। পাঠানো ব্যর্থ হলে লেখা মুছে যায় না, Retry বাটন। খালি চ্যাটের জন্য Empty state।
- **কল:** কল কোড ও UI পরিবর্তন করিনি (বিদ্যমান বাটন ঠিক আছে)। দেখুন "API/ব্যাকএন্ড" অংশ।

## PROMPT 02 — Create / Upload / Story / Loading
**পরিবর্তিত:** `uploadTracker.ts`, `reactionSound.ts`, `connectivity.ts`, `StoryCarousel.tsx`, `CreateModal.tsx`, `ReelUploadModal.tsx`, `SettingsPage.tsx`, `App.tsx`।
- **Create মেনু / Story / Reel / Post স্ক্রিন:** আগের ধাপের মতোই আলাদা তিনটা (Post/Story/Reel বটম-শিট মেনু)।
- **Story প্রগ্রেস:** "Your Story" অবতারের চারপাশে বৃত্তাকার রিং, আসল % (১–১০০), শেষে সবুজ ✓ ও "Posted!"; ব্যর্থ হলে "Failed" ও Retry কার্ড। "সফল" শুধু সার্ভারে লেখা শেষ হলে।
- **Story তালিকা:** সার্ভার নিশ্চিত করলেই স্টোরি বার রিফ্রেশ হয়; ইন্টারনেট ফিরলেও রিফ্রেশ।
- **কমপ্লিশন সাউন্ড:** আমাদের নিজের তৈরি তিন-নোটের ছোট চাইম (Web Audio, কোনো কপিরাইট ফাইল নয়)। শুধু ইউজার-অ্যাকশনের পর বাজে (অ্যাপ আপলোড শুরুর সময় অডিও ইঞ্জিন প্রস্তুত করে)। Settings → "Story Upload Complete Sound" টগল ও Volume স্লাইডার।
  - **কনফিগ কোথায়:** `src/lib/reactionSound.ts` → `UPLOAD_SOUND_CONFIG`। নিজের সাউন্ড চাইলে ফাইল `public/sounds/bana-upload-complete.mp3` রেখে `customFileUrl: 'sounds/bana-upload-complete.mp3'` দিন। ফাইল না চললে স্বয়ংক্রিয়ভাবে বিল্ট-ইন চাইমে ফিরে যায়।
- **গ্লোবাল আপলোড ম্যানেজার:** `uploadTracker.ts`; পেজ বদলালেও কার্ড দেখায়; একাধিক টাস্ক; **একই ফাইল একসাথে দুইবার আপলোড বন্ধ**; ব্যর্থ হলে Retry; শেষে সংশ্লিষ্ট কনটেন্ট রিফ্রেশ। অফলাইনে আপলোড শুরুই হয় না (স্পষ্ট বার্তা)।
- **সীমাবদ্ধতা (সত্য):** অ্যাপের ভেতরে পেজ বদলালে আপলোড চলে। ট্যাব বন্ধ/রিলোড/ব্রাউজার কিল হলে থামে। Service Worker/রিজিউমেবল-আফটার-রিলোড নেই, কারণ বর্তমান আর্কিটেকচারে নেই; এমন দাবি করা হয়নি।
- **লোডিং:** স্কেলিটন + BANA লোডার (২০ সেকেন্ড পর "Try again"); রুট-লোডিং আর পূর্ণ-স্ক্রিন সাদা পর্দা নয়।
- **অফলাইন:** ব্যানার + Try Again + অটো পুনরুদ্ধার; লোড হওয়া কনটেন্ট থাকে; অসম্পূর্ণ ডেটা "প্রকাশিত" দেখানো হয় না।

## PROMPT 03 — Profile Edit, Discover, Initial Loading
**পরিবর্তিত:** `ProfilePage.tsx`, `DiscoverPage.tsx`, `PeopleYouMayKnow.tsx`, `useFriendSuggestions.ts`, `AppShell.tsx`, `index.html`, `useMediaQuery.ts` (নতুন)।
- **Edit Profile:** কভার (মোবাইলে 2:1, বড় স্ক্রিনে 7:2) আলাদা, প্রোফাইল ছবি তার নিচের কিনারায় ওভারল্যাপ করে কিন্তু কাটে না; বাটন "Change Profile Photo / Change Cover Photo" আলাদা সারিতে; সেভ-করা হেডারের অনুপাতের সাথে মিল। মোবাইলে বটম-শিট। আপলোড ব্যর্থ হলে আগের ছবি অক্ষত (সেভের আগে ডেটাবেস লেখা হয় না)। পুরনো প্রিভিউ URL মুক্ত করা হয়। বিদ্যমান ফিল্ড অপরিবর্তিত।
- **ডুপ্লিকেট People You May Know — কারণ:** মোবাইলে একই স্ট্রিপ **দুইবার** বসানো ছিল; তাছাড়া ডেস্কটপ সাইডবার, ফিড-ইনলাইন কার্ড (আলাদা অ্যালগরিদম) ও স্ট্রিপ সবকটি আলাদা আলাদা ফেচ করত, ফলে একই ব্যক্তি একাধিক জায়গায়। **সমাধান:** একটাই ডেটা সোর্স (`useFriendSuggestions`), uid দিয়ে ডিডুপ, নিজেকে/ব্লক করা/ডিসমিস করা ইউজার বাদ; স্ট্রিপ (মোবাইল) অথবা সাইডবার (ডেস্কটপ) **একটাই** মাউন্ট হয়; ফিডের ভেতরের কার্ডগুলো ওই তালিকার পরের জন থেকে শুরু হয় (পুনরাবৃত্তি নেই)। "Not interested" প্রতি-ইউজার ডকুমেন্টে সেভ।
- **ইনিশিয়াল লেআউট ঝলকানির কারণ:** (১) থিম ফার্স্ট-পেইন্টের পরে বসত, (২) `loading`/প্রোফাইল আসার আগে হেডার "Sign In" দেখাত তারপর অবতার, (৩) Discover উইজেট ও বিজ্ঞাপন `firebaseUser`/`profile`/`settings` ধাপে ধাপে আসার প্রতিবার সব কোয়েরি আবার চালাত। **সমাধান:** `index.html`-এ প্রাক-পেইন্ট থিম স্ক্রিপ্ট; হেডারে auth-pending স্কেলিটন; উইজেট একবার, বিজ্ঞাপন auth শেষ হওয়ার পর স্থির ডিপেন্ডেন্সিতে।
- **ডুপ্লিকেট ফেচ:** উপরের ছাড়াও মেসেঞ্জার কনভার্সেশন লিসেনারের ডিপেন্ডেন্সি `firebaseUser` অবজেক্ট থেকে `uid`-এ।

## বদলানো ফাইল (সব মিলিয়ে, এই তিন ধাপে)
নতুন: `src/lib/useVisualViewport.ts`, `connectivity.ts`, `useMediaQuery.ts`, `tests/ui-dom/{messenger,story-ring,discover-profile,friend-suggestions-hook,tracker-sound}.test.tsx`।
সম্পাদিত: `MessengerPage.tsx`, `StoryCarousel.tsx`, `CreateModal.tsx`, `ReelUploadModal.tsx`, `SettingsPage.tsx`, `ProfilePage.tsx`, `DiscoverPage.tsx`, `PeopleYouMayKnow.tsx`, `useFriendSuggestions.ts`, `AppShell.tsx`, `App.tsx`, `PostCard.tsx`, `uploadTracker.ts`, `reactionSound.ts`, `index.html`, `scripts/build-all.mjs`, `package.json`।

## পরীক্ষা
**PASS (চালানো হয়েছে):** TypeScript; React Hook-নিয়ম পরীক্ষা (কোনো এরর নেই); প্রোডাকশন বিল্ড; ব্রাউজার-ধরনের (jsdom) ৪৪ টেস্ট — মেসেঞ্জার (লং-প্রেস শিট, রিপ্লাই প্রিভিউ ও জাম্প লেবেল, Seen অবতার, Delete for me ডাটাবেসে না লিখে লুকায়, Delete for everyone শুধু নিজের, লোড-এরর+Retry, 16px ইনপুট), স্টোরি রিং ও রিফ্রেশ, আপলোড ট্র্যাকার/ডুপ্লিকেট রোধ/সাউন্ড সেটিং, হেডার ঝলকানি, সাজেশন ডুপ্লিকেট, ফুলস্ক্রিন ভিডিও হুক-ক্র্যাশ; `test:verification` ৪৯ পাস; `test:storage` ৭/৭; `test:providers` ১১/১১।
**চালানো সম্ভব হয়নি / NOT VERIFIED:** আসল ফোন/ব্রাউজারে কীবোর্ড আচরণ (iOS/Android) ও চোখে লেআউট দেখা; আসল Firebase-এ মেসেজ/আপলোড/সীন; আসল কল (প্রোভাইডার কনফিগ ছাড়া); Firestore rules এমুলেটর টেস্ট (নেটওয়ার্ক সীমা); `test:backend`।

## API / ব্যাকএন্ড কনফিগ
- কল: আমি কোনো নতুন প্রোভাইডার বা কী বানাইনি। ডিফল্ট `webrtc_builtin` (Firestore সিগন্যালিং + STUN) কাজ করে, তবে কঠিন নেটওয়ার্কে (মোবাইল ডেটা/NAT) ভিডিও কলে **TURN সার্ভার** লাগতে পারে। TURN, LiveKit/Agora/100ms ব্যবহার করলে এগুলো লাগে: Render ব্যাকএন্ডে `TURN_SHARED_SECRET` ও TURN সার্ভার URL, প্রোভাইডারের API key/secret (**ব্যাকএন্ডে**, কখনো GitHub Pages ভেরিয়েবলে নয়), ফ্রন্টএন্ডে শুধু পাবলিক `VITE_BACKEND_URL`/`VITE_CALLING_PROVIDER`। বিস্তারিত `BANA_GUIDE_BN.md`।
- অ্যাডমিন আলাদা রিপো হলে GitHub Variable `VITE_ADMIN_URL`-এ অ্যাডমিনের পূর্ণ URL দিন।

## Firebase rules পরিবর্তন (প্রস্তাব — আমি করিনি, আপনার অনুমতি লাগবে)
শুধু সব ডিভাইসে "Delete for me" চাইলে: `messages` আপডেট rules-এ অংশগ্রহণকারীকে শুধু `deletedFor` অ্যারেতে নিজের uid যোগ করার অনুমতি, যেমন `incoming().diff(existing()).affectedKeys().hasOnly(['deletedFor']) && request.auth.uid in incoming().deletedFor`। এটি না করলে বর্তমান লোকাল-ডিভাইস সমাধান চলবে। আর কোনো rules পরিবর্তন লাগেনি।

## মোবাইল ও ডেস্কটপে যাচাই
১) মেসেঞ্জারে একটি চ্যাট খুলে ইনপুটে ট্যাপ করুন: কীবোর্ডের ঠিক উপরে ইনপুট ও Send দেখা যাবে, জুম হবে না। ২) বাবল চেপে ধরুন (~০.৫ সেকেন্ড): শিট। ৩) Story আপলোড: অবতার ঘিরে রিং ও % দেখুন, শেষে ✓ ও চাইম। ৪) ডেটা বন্ধ করে দেখুন: অফলাইন ব্যানার, ডেটা চালু হলে অটো ফিরে। ৫) Discover রিলোড করুন: "Sign In" ঝলক নেই, People you may know একবারই। ৬) Edit Profile: কভার ও ছবি ওভারল্যাপ না কেটে।
