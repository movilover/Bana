// One-off migration: move private fields off PUBLIC profiles into userPrivate/{uid}, then delete them from users/{uid}.
//   Moves: isMinor, accountRestrictionNote, messagingRestricted.  DRY RUN by default; idempotent.
//   cd functions && npm i && cd .. && GOOGLE_APPLICATION_CREDENTIALS=./serviceAccount.json node scripts/migrate-user-private-fields.mjs [--apply]
// Free on Spark (Admin SDK from your machine). NEVER commit serviceAccount.json.
// Safe order: deploy new client + rules FIRST (client falls back to legacy public values until this has run), then run this.
import { createRequire } from 'node:module';
const require = createRequire(new URL('../functions/package.json', import.meta.url));
const admin = require('firebase-admin');
admin.initializeApp();
const db = admin.firestore();
const apply = process.argv.includes('--apply');
const FIELDS = ['isMinor', 'accountRestrictionNote', 'messagingRestricted'];
let scanned = 0, moved = 0, last = null;
for (;;) {
  let q = db.collection('users').orderBy(admin.firestore.FieldPath.documentId()).limit(300);
  if (last) q = q.startAfter(last);
  const snap = await q.get();
  if (snap.empty) break;
  const batch = db.batch();
  for (const d of snap.docs) {
    scanned++;
    const src = d.data();
    const present = FIELDS.filter((k) => src[k] !== undefined);
    if (!present.length) continue;
    moved++;
    if (!apply) continue;
    const priv = { uid: d.id, updatedAt: admin.firestore.FieldValue.serverTimestamp() };
    present.forEach((k) => { priv[k] = src[k]; });
    // merge: never overwrite a newer value already present in userPrivate
    const existing = await db.collection('userPrivate').doc(d.id).get();
    const out = existing.exists ? Object.fromEntries(Object.entries(priv).filter(([k]) => existing.data()[k] === undefined)) : { ...priv, createdAt: admin.firestore.FieldValue.serverTimestamp() };
    batch.set(db.collection('userPrivate').doc(d.id), out, { merge: true });
    batch.update(d.ref, Object.fromEntries(present.map((k) => [k, admin.firestore.FieldValue.delete()])));
  }
  if (apply) await batch.commit();
  last = snap.docs[snap.docs.length - 1];
}
console.log(`${apply ? 'APPLIED' : 'DRY RUN'}: scanned ${scanned} users, ${moved} had private fields${apply ? ' (moved + removed from public docs)' : ''}.`);
