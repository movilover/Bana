/**
 * PROPOSED (never compiled or run) server-authoritative eligibility evaluator.
 * Uses the SAME pure engine as the browser (./monetizationRules.ts, drift-checked) but reads records with the
 * Admin SDK so the creator cannot influence any input.
 *
 * Wiring (not done here): export as a callable named `evaluateCreatorEligibility`, and have
 * `reviewMonetizationApplication` call `evaluateForUid` and store the snapshot with the decision.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  accountAgeDays, countContent, DEFAULT_COUNTING_POLICY, evaluateEligibility, normalizeRuleSet,
  type CountableRecord, type MetricSnapshot,
} from './monetizationRules';

const PAGE = 500;
const MAX_DOCS = 50_000;

async function scan(col: string, uid: string): Promise<{ rows: CountableRecord[]; truncated: boolean }> {
  const db = getFirestore();
  const rows: CountableRecord[] = [];
  let last: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  for (;;) {
    let q = db.collection(col).where('authorId', '==', uid).orderBy('__name__').limit(PAGE);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    snap.docs.forEach((d) => {
      const x = d.data();
      rows.push({
        id: d.id, authorId: x.authorId, type: x.type, status: x.status, visibility: x.visibility,
        removed: x.status === 'removed' || x.isRemoved === true, hidden: x.isHidden === true || x.hidden === true,
        deletedAt: x.deletedAt, moderationStatus: x.moderationStatus, contentHash: x.contentHash ?? null,
      });
    });
    if (snap.size < PAGE) return { rows, truncated: false };
    last = snap.docs[snap.docs.length - 1];
    if (rows.length >= MAX_DOCS) return { rows, truncated: true };
  }
}

export async function evaluateForUid(uid: string) {
  const db = getFirestore();
  const [rsSnap, userSnap] = await Promise.all([
    db.doc('monetizationRuleSets/current').get(),
    db.doc(`users/${uid}`).get(),
  ]);
  // No published rule set => program treated as OFF (fail closed). Legacy migration is a client/admin concern.
  const ruleSet = normalizeRuleSet(rsSnap.exists ? rsSnap.data() : null);
  const user = userSnap.data() || {};
  const metrics: MetricSnapshot = {};
  const followers = await db.collection('userFollows').where('followingId', '==', uid).count().get();
  metrics.followers = followers.data().count;
  const [posts, reels, stories] = await Promise.all([scan('posts', uid), scan('reels', uid), scan('stories', uid)]);
  const set = (k: 'posts' | 'videos' | 'reels' | 'stories', s: { rows: CountableRecord[]; truncated: boolean }) => {
    const r = countContent(k, s.rows, uid, DEFAULT_COUNTING_POLICY);
    if (!s.truncated) metrics[k] = r.count;
  };
  set('posts', posts); set('videos', posts); set('reels', reels); set('stories', stories);
  const created = user.createdAt?.toMillis?.() ?? null;
  metrics.accountAgeDays = accountAgeDays(created, Date.now()) ?? undefined;
  metrics.goodStanding = user.accountStatus === 'active' && !user.messagingRestricted;
  const evaluation = evaluateEligibility(ruleSet, metrics);
  const snapshot = { uid, evaluation, metrics, computedAt: Date.now(), ruleSetVersion: ruleSet.version, source: 'server' };
  await db.collection('eligibilitySnapshots').add(snapshot);
  return snapshot;
}

export const evaluateCreatorEligibility = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  return evaluateForUid(req.auth.uid);
});
