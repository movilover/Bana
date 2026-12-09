# BANA_SITE_final: এক কমান্ডে ডিপ্লয় (সর্বশেষ)

`Download/User_and_Admin_Plan/` ফোল্ডারে `BANA_SITE_final.zip` রেখে Termux-এ এই একটা কমান্ড পেস্ট করুন। টোকেন চাইলে পেস্ট করুন (লেখা দেখা যাবে না)।

```
[ -d ~/storage/downloads ] || termux-setup-storage; pkg install -y git nodejs unzip && D=~/storage/downloads/User_and_Admin_Plan && mkdir -p "$D/BANA_SITE_final" && rm -rf "$D/BANA_SITE_final/BANA_SITE" && unzip -q -o "$D/BANA_SITE_final.zip" -d "$D/BANA_SITE_final" && cd "$D/BANA_SITE_final/BANA_SITE" && BANA_SRC="$PWD" bash bana-oneshot-deploy.sh
```

---

# সবচেয়ে সহজ উপায় (নতুন, প্রস্তাবিত): একটাই কমান্ড

1. ফোনের **Download** ফোল্ডারে শুধু নতুন `User_and_Admin_Plan_Update.zip` রাখুন (পুরনো কপি মুছে দিন)।
2. Termux-এ এই একটা কমান্ড পেস্ট করুন:

```
pkg install -y git nodejs unzip && Z=$(ls -t ~/storage/downloads/User_and_Admin_Plan*.zip | head -1) && unzip -p "$Z" BANA_SITE/bana-oneshot-deploy.sh > ~/bana-deploy.sh && bash ~/bana-deploy.sh
```

3. টোকেন চাইলে পেস্ট করুন (লেখা দেখা যাবে না), Enter চাপুন।

এই স্ক্রিপ্ট নিজে: নতুন জিপ খুঁজে নেয় (পুরনো হলে থামে), সব ফাইল যাচাই করে, GitHub-এর আসল রিপো ক্লোন করে তার ওপর ফাইল বসায় (তাই পুশ "rejected" হয় না), পুশ করে, Pages ঠিক করে, আর শেষে Deploy ও CI ফলাফল দেখায়। কোনো ধাপ ফেল করলে ধাপের নাম দেখায়।

টোকেনে **repo** ও **workflow** দুটো অনুমতি লাগবে। কাজ শেষে টোকেন মুছে ফেলুন।

---

# BANA — Termux-এ এক কমান্ডে ডিপ্লয়

## আগে একবার (প্রথমবারই)
1. ফোনে Termux খুলুন এবং চালান: `termux-setup-storage` (অনুমতি দিন)।
2. `User_and_Admin_Plan_Update.zip` ফাইলটা ফোনের **Download** ফোল্ডারে রাখুন।
3. GitHub-এ একটা খালি রিপোজিটরি বানান (যেমন `Bana`) এবং **Personal Access Token** নিন:
   GitHub → Settings → Developer settings → Personal access tokens → `repo` + `workflow` অনুমতি।

## মূল কমান্ড (সাইট: ইউজার + অ্যাডমিন একসাথে)
Termux-এ নিচের পুরো লাইনটা কপি করে পেস্ট করুন:

```bash
pkg update -y && pkg install -y git nodejs unzip && mkdir -p ~/bana && unzip -o ~/storage/downloads/User_and_Admin_Plan_Update.zip -d ~/bana && cd ~/bana/BANA_SITE && bash deploy-site-termux.sh
```

স্ক্রিপ্ট যা করবে: নাম/ইমেইল চাইবে (প্রথমবার), রিপো URL চাইবে (যেমন `https://github.com/movilover/Bana.git`), তারপর পুশ করবে। পাসওয়ার্ডের জায়গায় **Token** বসান।
রিপোতে আগে থেকে অন্য ফাইল থাকলে পুশ বাতিল হলে "Overwrite? y/N" জিজ্ঞেস করবে; `y` দিলে পুরনো রিপো এই সংস্করণ দিয়ে বদলে যাবে।

## পুশের পর GitHub-এ (একবার)
1. রিপো → **Settings → Pages → Source = GitHub Actions**
2. **Actions** ট্যাবে সবুজ টিকের জন্য ৩–৫ মিনিট অপেক্ষা।
3. ইউজার সাইট: `https://movilover.github.io/<রিপো>/` — অ্যাডমিন: `https://movilover.github.io/<রিপো>/admin/`
4. Firebase Console → Authentication → Settings → **Authorized domains** → `movilover.github.io` যোগ করুন।

## পরে কোড বদলালে
আবার একই কমান্ড (নতুন জিপ দিয়ে)। রিপো URL আর চাইবে না।

---

# Firebase rules ডিপ্লয় (ঐচ্ছিক, আলাদা জিপ)
`BANA_RULES_ONLY.zip` (শুধু rules) অথবা `BANA_SECURITY_FIREBASE_FILES.zip` (সব সিকিউরিটি ফাইল) Download-এ রেখে:

```bash
pkg install -y nodejs unzip && mkdir -p ~/bana-rules && unzip -o ~/storage/downloads/BANA_RULES_ONLY.zip -d ~/bana-rules && cd ~/bana-rules/BANA_RULES_ONLY && bash deploy-termux.sh
```
প্রথমবার `firebase login --no-localhost` এর লিংক আসবে; খুলে অনুমতি দিয়ে কোড পেস্ট করুন। প্রজেক্ট `bana-a5770`; পাঠানোর আগে Enter চাইবে।
(সব সিকিউরিটি ফাইল চাইলে একই কমান্ডে `BANA_RULES_ONLY` এর জায়গায় `BANA_SECURITY_FIREBASE_FILES` লিখুন।)

---

# ভেরিয়েবল ও API
সব বিস্তারিত `BANA_GUIDE_BN.md`-তে। সংক্ষেপে: GitHub → Settings → Secrets and variables → Actions → **Variables** → New repository variable → তারপর Actions থেকে **Run workflow**। শুধু পাবলিক মান (`VITE_BACKEND_URL` ইত্যাদি) দিন; সিক্রেট কী কখনো নয়।

# সমস্যা হলে
| লক্ষণ | সমাধান |
|---|---|
| `unzip: cannot find` | জিপটা Download-এ আছে কিনা এবং `termux-setup-storage` দিয়েছেন কিনা দেখুন |
| পুশে "Authentication failed" | পাসওয়ার্ডের জায়গায় Token বসান |
| সাদা পেজ | Settings → Pages → Source অবশ্যই **GitHub Actions** |
| লগইন হয় না | Firebase → Authorized domains-এ `movilover.github.io` |
