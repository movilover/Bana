# BANA ডিজাইন আপডেট — পরিবর্তনের তালিকা (শুধু UI)

ব্যাকএন্ড, API, Firebase, রুট, WebRTC, অথ — কিছুই বদলানো হয়নি।

## পরিবর্তিত ফাইল
- `src/index.css` — BANA টোকেন (#0866FF, #F3F6FA, #172033, #778195), চ্যাট ওয়ালপেপার, কল স্ক্রিন, ওয়েভফর্ম অ্যানিমেশন, স্কেলিটন, স্টোরি রিং
- `index.html` — theme-color/ফেভিকন/বুট স্ক্রিনের রঙ
- `src/components/common/BanaLogo.tsx` — ব্লু গ্রেডিয়েন্ট লোগো
- `src/components/layout/AppShell.tsx` — হেডার আইকন, ডেস্কটপ সাইডবার অ্যাকটিভ স্টেট, মোবাইল বটম নেভ + মাঝের Create বাটন
- `src/components/feed/StoryCarousel.tsx` — গ্রেডিয়েন্ট স্টোরি রিং, Your Story/Add বাটন
- `src/components/feed/PostCard.tsx` — কার্ড ও অ্যাকশন বার
- `src/pages/DiscoverPage.tsx` — কম্পোজার ("What's on your mind?" + Photo/Video/Voice/Poll), কার্ড
- `src/pages/ReelsPage.tsx` — মেইন ট্যাব এখন শুধু For You / Following / Trending
- `src/pages/MessengerPage.tsx` — চ্যাট ওয়ালপেপার, বাবল, ট্যাব পিল, ভয়েস বাবলে টোন
- `src/components/voice/VoiceRecorderAndPlayer.tsx` — রেকর্ডিং UI (লাইভ ওয়েভফর্ম, টাইমার, Cancel/Stop), প্রিভিউ, প্লেয়ার
- `src/components/messenger/GlobalCallOverlay.tsx` — ফুল-স্ক্রিন Incoming/Active কল স্ক্রিন
- `src/pages/ProfilePage.tsx` — প্রোফাইল ট্যাব ও কাভার স্টাইল
- অন্যান্য পেজে শুধু কার্ড ক্লাস (`bana-card`) বদলেছে: Verification, CreatorStudio, Saved, VideoAnalytics, FeedFriendSuggestions, SponsoredAdCard

## অল্প লজিক-সংলগ্ন পরিবর্তন (সৎভাবে জানাচ্ছি)
1. **রিলস ট্যাব**: `FEED_TABS` থেকে New/Entertainment/Technology/Education/Gaming/Lifestyle বাদ (আপনার নির্দেশ অনুযায়ী)। ডেটা ও ফিল্টার কোড অক্ষত।
2. **ভয়েস রেকর্ডার**: রেকর্ডিং চলাকালীন Cancel বাটন যোগ হয়েছে (আগে শুধু Stop ছিল)। রেকর্ডিং/আপলোড/API কোড একই। লাইভ ওয়েভফর্মের জন্য একই analyser থেকে ডিসপ্লে-অনলি স্যাম্পলিং যোগ হয়েছে।
3. **VoicePlayer**: ঐচ্ছিক `tone` প্রপ যোগ (শুধু রঙের জন্য)।

## যা করা হয়নি
- আলাদা "Videos" পেজ/রুট প্রজেক্টে নেই; নতুন ফিচার বানানো হয়নি।
- Hold বাটন: বর্তমান কলিং সিস্টেমে নেই, তাই ভান করে যোগ করা হয়নি।
- Messenger-এর Chats/Active/Groups ট্যাব রিডিজাইন: বিদ্যমান ট্যাব (All/Unread/Groups/Requests/Calls) রেখে শুধু স্টাইল বদলেছে।
- পুরো প্রোফাইল/ভিডিও কার্ড লেআউটের গভীর রিডিজাইন বাকি।

## ভেরিফিকেশন অবস্থা
এই পরিবেশে `node_modules` ও ইন্টারনেট নেই, তাই `npm run build` ও ব্রাউজার টেস্ট **চালানো যায়নি**। শুধু TypeScript সিনট্যাক্স চেক (পরিবর্তিত ফাইলে কোনো সিনট্যাক্স এরর নেই) হয়েছে।
ডিপ্লয়ের আগে নিজের মেশিনে চালান:
```
npm ci
npm run lint
npm run build
npm run dev
```
