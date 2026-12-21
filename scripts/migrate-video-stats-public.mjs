// One-off migration: copy ranking-safe aggregates from videoStats (now PRIVATE) into videoStatsPublic.
// Free on Spark (uses the Admin SDK from your own machine; no Cloud Functions). DRY RUN by default.
//   cd functions && npm i && cd .. && GOOGLE_APPLICATION_CREDENTIALS=./serviceAccount.json node scripts/migrate-video-stats-public.mjs [--apply]
// NEVER commit serviceAccount.json. Reads: 1 per videoStats doc. Writes (only with --apply): 1 per doc. Idempotent (merge).
import { createRequire } from 'node:module';
const require = createRequire(new URL('../functions/package.json', import.meta.url));
const admin = require('firebase-admin');
admin.initializeApp();
const db = admin.firestore();
const apply = process.argv.includes('--apply');
const PUBLIC = ['ownerId', 'contentType', 'contentId', 'contentCreatedAt', 'plays', 'validViews', 'watchTimeMs', 'completions', 'rewatches', 'skips', 'notInterested', 'hides', 'distStatus', 'updatedAt'];
let n = 0, w = 0, last = null;
for (;;) {
  let q = db.collection('videoStats').orderBy(admin.firestore.FieldPath.documentId()).limit(300);
  if (last) q = q.startAfter(last);
  const snap = await q.get();
  if (snap.empty) break;
  const batch = db.batch();
  for (const d of snap.docs) {
    n++;
    const src = d.data();
    const out = Object.fromEntries(PUBLIC.filter((k) => src[k] !== undefined).map((k) => [k, src[k]]));
    if (apply) { batch.set(db.collection('videoStatsPublic').doc(d.id), out, { merge: true }); w++; }
  }
  if (apply) await batch.commit();
  last = snap.docs[snap.docs.length - 1];
}
console.log(`${apply ? 'APPLIED' : 'DRY RUN'}: scanned ${n} videoStats docs, wrote ${w} videoStatsPublic docs.`);
