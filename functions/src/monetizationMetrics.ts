/**
 * Server-authoritative eligibility metrics (Admin SDK). Counts come from the database records themselves, never from
 * client-supplied numbers. Metrics that need a server-validated event stream (qualified views, watch time, engagements)
 * are intentionally NOT produced here, so they evaluate as "unknown" and can never grant eligibility.
 */
import * as admin from 'firebase-admin';
import {
  accountAgeDays, countContent, DEFAULT_COUNTING_POLICY, evaluateEligibility, normalizeRuleSet,
  type CountableRecord, type EligibilityEvaluation, type MetricSnapshot, type MonetizationRuleSet,
} from './monetizationRules';

const PAGE = 500;
const MAX_DOCS = 50_000;

async function scanAuthorRecords(db: admin.firestore.Firestore, col: string, uid: string): Promise<{ rows: CountableRecord[]; truncated: boolean }> {
  const rows: CountableRecord[] = [];
  let last: admin.firestore.QueryDocumentSnapshot | undefined;
  for (;;) {
    let q = db.collection(col).where('authorId', '==', uid).orderBy(admin.firestore.FieldPath.documentId()).limit(PAGE);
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

export async function loadPublishedRuleSet(db: admin.firestore.Firestore): Promise<MonetizationRuleSet | null> {
  const snap = await db.collection('monetizationRuleSets').doc('current').get();
  return snap.exists ? normalizeRuleSet(snap.data()) : null;
}

export async function collectServerMetrics(db: admin.firestore.Firestore, uid: string, user: Record<string, any>): Promise<{ metrics: MetricSnapshot; truncatedKinds: string[] }> {
  const metrics: MetricSnapshot = {};
  const truncatedKinds: string[] = [];
  const followers = await db.collection('userFollows').where('followingId', '==', uid).count().get();
  metrics.followers = followers.data().count;
  const [posts, reels, stories] = await Promise.all([
    scanAuthorRecords(db, 'posts', uid), scanAuthorRecords(db, 'reels', uid), scanAuthorRecords(db, 'stories', uid),
  ]);
  const put = (k: 'posts' | 'videos' | 'reels' | 'stories', s: { rows: CountableRecord[]; truncated: boolean }) => {
    if (s.truncated) { truncatedKinds.push(k); return; } // unknown, never a silent under-count
    metrics[k] = countContent(k, s.rows, uid, DEFAULT_COUNTING_POLICY).count;
  };
  put('posts', posts); put('videos', posts); put('reels', reels); put('stories', stories);
  const created = typeof user.createdAt?.toMillis === 'function' ? (user.createdAt.toMillis() as number) : null;
  const age = accountAgeDays(created, Date.now());
  if (age !== null) metrics.accountAgeDays = age;
  metrics.goodStanding = user.accountStatus === 'active' && !user.messagingRestricted;
  return { metrics, truncatedKinds };
}

/** Evaluates the published rule set for one member and stores the evidence snapshot (server-written, immutable). */
export async function evaluatePublishedRuleSet(db: admin.firestore.Firestore, uid: string, user: Record<string, any>, ruleSet: MonetizationRuleSet): Promise<EligibilityEvaluation> {
  const { metrics, truncatedKinds } = await collectServerMetrics(db, uid, user);
  const evaluation = evaluateEligibility(ruleSet, metrics);
  await db.collection('eligibilitySnapshots').add({
    uid, source: 'server', ruleSetVersion: ruleSet.version, status: evaluation.status, evaluation, metrics, truncatedKinds,
    computedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  return evaluation;
}
