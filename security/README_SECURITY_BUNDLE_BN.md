# BANA সিকিউরিটি ও Firebase ফাইল (ডিপ্লয়-যোগ্য)
- rules: firestore.rules, storage.rules, firestore.indexes.json
- security/ (নীতি ও গাইড), tests/security/ (rules টেস্ট), scripts/ (index যাচাই, migration), functions/ (Cloud Functions, Blaze লাগে), docs/SUPER_ADMIN_RECOVERY.md, .github/workflows/deploy-firebase-rules.yml
## Termux থেকে Firebase-এ ডিপ্লয় (Spark/ফ্রি)
`bash deploy-termux.sh` — শুধু rules + indexes যায়। Cloud Functions ডিপ্লয় হয় না (Blaze লাগে)।
## GitHub থেকে অটো
deploy-firebase-rules.yml: রিপোতে secret `FIREBASE_SERVICE_ACCOUNT` দিলে rules পরিবর্তনে অটো ডিপ্লয়।
## টেস্ট
`npm install && npm run test:rules` (Java + firebase-tools + ইন্টারনেট লাগে)।
ইউজার সাইটের parity টেস্ট এই ফোল্ডারটাকে `../BANA_SECURITY_FIREBASE_FILES` নামে পাশে রাখলে rules পড়তে পারে।
