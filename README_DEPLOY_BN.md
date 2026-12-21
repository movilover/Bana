# BANA — ডিপ্লয় গাইড (সংক্ষেপে)

> এই ZIP-এর ফাইলগুলোই Termux-এ আপনার চেক করা ফাইল। শুধু ডিপ্লয়ের স্ক্রিপ্ট ও এই গাইড যোগ হয়েছে।

## তিনটা ZIP কী কী
| ZIP | কী আছে | কখন লাগে |
|---|---|---|
| **১. `User_and_Admin_Plan_Final.zip`** | সম্পূর্ণ সাইট: User Site + Admin Panel + Backend + Workers + Database + সব স্ক্রিপ্ট + টেস্ট (rules ফাইলও ভেতরে, কারণ টেস্ট/CI-তে লাগে) | সাইট ডিপ্লয়ের জন্য |
| **২. `BANA_Firebase_Rules.zip`** | শুধু `firestore.rules`, `storage.rules`, `firestore.indexes.json` + ডিপ্লয় স্ক্রিপ্ট | Firebase Console-এ কপি-পেস্ট বা Termux থেকে rules প্রকাশের জন্য |
| **৩. `BANA_Security_Complete.zip`** | সব নিরাপত্তা ফাইল: rules, indexes, Cloud Functions কোড, security ডক, emulator টেস্ট, স্ক্রিপ্ট, রিকভারি গাইড | সংরক্ষণ / পরবর্তী ডিপ্লয় / অডিট |

## A) সাইট ডিপ্লয় (User + Admin একসাথে, GitHub Pages) — এক কমান্ড, আনজিপ লাগবে না
1. `User_and_Admin_Plan_Final.zip` ফোনের **Download** ফোল্ডারে রাখুন (পুরনো `User_and_Admin_Plan*.zip` মুছে দিন)।
2. Termux-এ পেস্ট করুন:
```bash
[ -d ~/storage/downloads ] || termux-setup-storage; pkg install -y unzip >/dev/null 2>&1; Z=$(ls -t ~/storage/downloads/User_and_Admin_Plan*.zip 2>/dev/null | head -1); if [ -f "$Z" ]; then unzip -p "$Z" BANA_SITE/deploy-all-termux.sh > ~/deploy-all.sh && bash ~/deploy-all.sh "$Z"; else echo "ZIP not found: put User_and_Admin_Plan_Final.zip in Download"; fi
```
3. শুধু GitHub token চাইবে (`repo` + `workflow`, লেখা দেখা যাবে না, সংরক্ষণ হয় না)। শেষে ডিপ্লয় মুছে ফেলুন।
4. স্ক্রিপ্ট নিজে: ZIP যাচাই (অক্ষত/সম্পূর্ণ/সর্বশেষ ভার্সন) → অফিলাইন পরীক্ষা (১৭২ টেস্ট) → `movilover/Bana`-তে push → Pages build → দুই পেজ HTTP 200 কিনা নিশ্চিত।
   - User: https://movilover.github.io/Bana/
   - Admin: https://movilover.github.io/Bana/admin/
   - শুধু যাচাই (push ছাড়া): কমান্ডের আগে `BANA_DRY_RUN=1` বসান।

## B) Rules প্রকাশ (Firebase) — আলাদা ও সচেতন ধাপ
rules **নিজে নিজে প্রকাশ হয় না** (GitHub workflow এখন শুধু হাতে চালালে, `DEPLOY` লিখে)। Termux থেকে:
```bash
cd <যেখানে rules ZIP খুলেছেন>
bash deploy-rules-termux.sh --check      # শুধু যাচাই, কিছু প্রকাশ হয় না
bash deploy-rules-termux.sh              # DEPLOY লিখলে প্রকাশ হবে
```
**আগে অবশ্যই:** Firebase Console → Firestore → Rules থেকে বর্তমান rules কপি করে রাখুন (রোলব্যাক)। ডিপ্লয়ের পর লগইন, পোস্ট, লাইক, নোটিফিকেশন, Admin → Monetization পরীক্ষা করুন।
বিকল্প (কোনো টুল ছাড়া): Console → Firestore → Rules-এ `firestore.rules`-এর পুরো লেখা পেস্ট করে **Publish**; Indexes-এর জন্য CLI স্ক্রিপ্টই সহজ।

## যা ডিপ্লয় হয় না (ইচ্ছাকৃত)
- **Cloud Functions** — Blaze (পেইড) প্ল্যান লাগে; অনুমোদন ছাড়া নয়। ততদিন monetization বন্ধ, payout বন্ধ, Highlights বন্ধ।
- Backend (কলিং) → Render; Workers → Cloudflare; Database → Supabase: `deployment/` ফোল্ডারের গাইড দেখুন।

## নিরাপত্তা নোট
কোনো সিক্রেট ZIP-এ নেই (`.env.example` মাত্র)। Firebase Console-এ API key-তে referrer restriction দিন। বাকি খোলা নিরাপত্তা সিদ্ধান্ত: `docs/BANA_BLOCKERS_AND_OWNER_ACTIONS.md`।

## রোলব্যাক
- সাইট: GitHub-এ আগের commit-এ revert → Pages নিজে আবার বিল্ড করবে।
- Rules: Console → Firestore → Rules → History → আগের সংস্করণ Publish।
