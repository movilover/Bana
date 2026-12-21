# BANA ডিপ্লয়মেন্ট, ব্যাকআপ ও রোলব্যাক গাইড

> **সতর্কতা:** এই প্যাকেজ এখনও *development checkpoint*। নিচের ধাপ ১–৩ (ইনস্টল, টেস্ট, emulator) সফল না হওয়া পর্যন্ত প্রোডাকশনে ডিপ্লয় করবেন না। এই রানে কিছুই ডিপ্লয় করা হয়নি।

## ১. প্রয়োজনীয় টুল
Node.js 20+, npm, Java 21 (Firebase emulator-এর জন্য), `npm i -g firebase-tools`, Git। Termux-এ build/টেস্ট চলতে পারে, কিন্তু Firebase emulator Termux-এ অনির্ভরযোগ্য — rules টেস্ট PC বা GitHub Actions-এ চালান।

## ২. ইনস্টল (নেটওয়ার্কসহ মেশিনে)
```bash
npm ci
npm --prefix admin ci
npm --prefix backend ci
npm --prefix functions ci
npm run test:rules:install        # tests/security-এর নিজস্ব dependency
```

## ৩. যাচাই (সবকটি সফল হতে হবে)
```bash
npm run lint
npm run build
npm --prefix admin run build
npm run test:verification         # 170 টেস্ট (এই রানে পাস)
npm run test:providers
npm run test:storage
npm run test:backend
npm run test:ui:dom
npm run test:admin:dom
npm run validate:indexes
npm run test:rules                # Firestore/Storage emulator — নতুন round3.rules.test.mjs সহ (এখনও চালানো হয়নি)
```
ব্যর্থ হলে আউটপুটসহ আমাকে পাঠান; ডিপ্লয় করবেন না।

## ৪. ব্যাকআপ (ডিপ্লয়ের আগে, বাধ্যতামূলক)
1. Firebase Console → Firestore → Rules → বর্তমান rules কপি করে রাখুন (এবং `firestore.rules` Git tag করুন: `git tag pre-security-merge`)।
2. Firestore ডেটা export: `gcloud firestore export gs://<bucket>/backup-$(date +%F)` (Blaze/billing লাগে) — না থাকলে Console থেকে কমপক্ষে `adminRoles`, `users`, `monetizationPolicies`, `adminSettings` ম্যানুয়ালি export করুন।
3. মিডিয়া: আপনার storage provider (R2/B2/Supabase) থেকে snapshot; `node scripts/backup-manifest-cli.mjs` দিয়ে manifest।

## ৫. ডিপ্লয় ক্রম (স্টেজিংয়ে আগে)
```bash
firebase use <staging-project>
firebase deploy --only firestore:rules,firestore:indexes   # ১) rules + indexes
npm run build && firebase deploy --only hosting            # ২) সাইট (user + admin config অনুযায়ী)
# ৩) Functions — শুধু Blaze অনুমোদনের পর:
firebase deploy --only functions
```
প্রোডাকশনে একই ক্রম, স্টেজিংয়ে ম্যানুয়াল পরীক্ষার পর।

## ৬. ফিচার চালু করার নিরাপদ ক্রম
- **Monetization:** Admin → Monetization → Eligibility Rules (প্রতিটি শর্ত নিজে সেট করুন, কারণসহ publish) → Revenue Sources (উৎস, %, মুদ্রা, funding নিশ্চিত) → Policy-তে minimum payout ও payout method → সবশেষে master switch ON। এর কোনোটি না করলে সবকিছু বন্ধ থাকে।
- **Story Highlights:** (ক) rules + `onHighlightWritten` ডিপ্লয়, (খ) emulator টেস্ট পাস, (গ) Admin → Platform Settings → "Enable Story Highlights"। Functions না চললে Highlights শুধু মালিক দেখতে পাবে (নিরাপদ ডিফল্ট)।
- **Message relay (Node backend):** `MESSAGE_RELAY_ENABLED` ডিফল্ট `false` — membership যাচাই তৈরি না হওয়া পর্যন্ত `true` করবেন না।

## ৭. পরিবেশ ও সিক্রেট
`.env.example` ফাইলগুলো (root, `admin/`, `backend/`) থেকে `.env` বানান। সিক্রেট কখনো ZIP/Git-এ নয়। GitHub Actions-এ `Settings → Secrets` ব্যবহার করুন। Firebase web API key সর্বজনীন হলেও Google Cloud-এ referrer/API restriction দিন।

## ৮. রোলব্যাক
- **Rules:** Console → Rules → History থেকে আগের সংস্করণ publish, অথবা `git checkout pre-security-merge -- firestore.rules && firebase deploy --only firestore:rules`।
- **Hosting:** `firebase hosting:rollback` বা আগের build পুনরায় ডিপ্লয়।
- **Functions:** আগের tag থেকে `firebase deploy --only functions`; শুধু Highlights বন্ধ করতে Platform Settings-এ flag OFF।
- **ডেটা:** নতুন collection (`monetizationRuleSets*`, `eligibilitySnapshots`, `revenueSourceHistory`, `storyHighlights`, `highlightAudit`) পুরোনো সংস্করণ উপেক্ষা করে; ফেলে রাখা নিরাপদ। কোনো বিদ্যমান ডকুমেন্ট পুনর্লিখিত হয়নি।

## ৯. ডিপ্লয়-পরবর্তী পরীক্ষা (হাতে)
লগইন/লগআউট; পোস্ট তৈরি; নোটিফিকেশন (like/follow); Reels dislike (আগে rule-এর অভাবে ব্যর্থ হতো); Admin → Monetization ট্যাব; Light/Dark; মোবাইল ও ডেস্কটপ।
