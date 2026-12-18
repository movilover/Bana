/**
 * Phase 02 — persistence + record-based counting for the admin-configurable eligibility program.
 *
 * Collections (all NEW, additive; no existing document is modified or deleted):
 *   monetizationRuleSets/current            the published rule set (version-stamped)
 *   monetizationRuleSetHistory/v{n}         immutable before/after record, written in the SAME transaction
 *
 * SECURITY NOTE: Firestore rules for these collections are NOT part of this package. Until rules that
 * restrict writes to authorised admins exist, treat the writes below as UI-gated only. See
 * docs/BANA_PHASE_02_REPORT.md ("Required rules") for the proposed rule text.
 *
 * COUNTING NOTE: `collectCreatorMetrics` reads the underlying records and applies the pure counting
 * policy from monetizationRules.ts. It is run from the admin (trusted) UI for review, and by the
 * creator for a non-authoritative preview. A scheduled server evaluator is specified in
 * proposed_server/ but cannot run in this package (no Cloud Functions / Admin SDK available).
 */
import {
  collection, doc, getCountFromServer, getDoc, getDocs, limit, orderBy, query, runTransaction,
  serverTimestamp, startAfter, where,
} from 'firebase/firestore';
import { db } from '@/src/firebase';
import { fetchMonetizationPolicy } from '@/src/lib/monetization';
import {
  accountAgeDays, countContent, createEmptyRuleSet, diffRuleSets, evaluateEligibility, migrateLegacyPolicy,
  normalizeRuleSet, validateRuleSet, DEFAULT_COUNTING_POLICY,
  type CountableRecord, type CountingPolicy, type EligibilityEvaluation, type MetricSnapshot, type MonetizationRuleSet,
} from '@/src/lib/monetizationRules';

export type RuleSetSource = 'published' | 'migrated_legacy' | 'unavailable';

export interface LoadedRuleSet {
  ruleSet: MonetizationRuleSet;
  source: RuleSetSource;
  /** Present when source === 'unavailable'. Callers must treat the program as unavailable (fail closed). */
  error?: string;
}

export const RULESET_COLLECTION = 'monetizationRuleSets';
export const RULESET_HISTORY_COLLECTION = 'monetizationRuleSetHistory';

/** Fail-closed read: any error yields a DISABLED empty rule set, never invented thresholds. */
export async function fetchRuleSet(): Promise<LoadedRuleSet> {
  try {
    const snap = await getDoc(doc(db, RULESET_COLLECTION, 'current'));
    if (snap.exists()) return { ruleSet: normalizeRuleSet(snap.data()), source: 'published' };
    const legacy = await fetchMonetizationPolicy();
    return { ruleSet: migrateLegacyPolicy(legacy), source: 'migrated_legacy' };
  } catch (e: any) {
    return { ruleSet: createEmptyRuleSet(), source: 'unavailable', error: String(e?.message || e || 'read failed') };
  }
}

export interface SaveRuleSetParams {
  /** The rule set being published. `version` MUST be the version the admin loaded (optimistic concurrency). */
  next: MonetizationRuleSet;
  adminUid: string;
  adminName?: string;
  reason: string;
}

/**
 * Publishes a rule set. One transaction: verifies the stored version still equals `next.version`,
 * writes the new current document (version + 1) and the immutable history record together.
 * Throws on validation errors, missing reason, or a concurrent edit.
 */
export async function saveRuleSet(params: SaveRuleSetParams): Promise<number> {
  const reason = params.reason.trim();
  if (reason.length < 3) throw new Error('A short reason is required for every eligibility policy change.');
  if (!params.adminUid) throw new Error('Not signed in as an admin.');
  const issues = validateRuleSet(params.next);
  if (issues.length) throw new Error(`Invalid rule set: ${issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);

  const currentRef = doc(db, RULESET_COLLECTION, 'current');
  return runTransaction(db, async (tx) => {
    const cur = await tx.get(currentRef);
    const stored = cur.exists() ? normalizeRuleSet(cur.data()) : null;
    const storedVersion = stored ? stored.version : 0;
    if (storedVersion !== params.next.version) {
      throw new Error(`The rule set changed since you opened it (stored v${storedVersion}, yours v${params.next.version}). Reload and re-apply your edit.`);
    }
    const changed = diffRuleSets(stored, params.next);
    if (stored && changed.length === 0) return storedVersion; // nothing to publish
    const newVersion = storedVersion + 1;
    const histRef = doc(db, RULESET_HISTORY_COLLECTION, `v${newVersion}`);
    const hist = await tx.get(histRef);
    if (hist.exists()) throw new Error(`History record v${newVersion} already exists; refusing to overwrite.`);
    const published = { ...params.next, version: newVersion };
    tx.set(currentRef, { ...published, updatedBy: params.adminUid, updatedAt: serverTimestamp() });
    tx.set(histRef, {
      version: newVersion,
      changedBy: params.adminUid,
      changedByName: params.adminName || '',
      changedFields: changed,
      before: stored,
      after: published,
      reason,
      createdAt: serverTimestamp(),
    });
    return newVersion;
  });
}

export interface RuleSetHistoryEntry {
  version: number;
  changedBy: string;
  changedByName?: string;
  changedFields: string[];
  reason: string;
  createdAt?: any;
}

export async function fetchRuleSetHistory(max = 30): Promise<RuleSetHistoryEntry[]> {
  const snap = await getDocs(query(collection(db, RULESET_HISTORY_COLLECTION), orderBy('version', 'desc'), limit(max)));
  return snap.docs.map((d) => {
    const x = d.data() as any;
    return { version: Number(x.version), changedBy: String(x.changedBy || ''), changedByName: x.changedByName, changedFields: Array.isArray(x.changedFields) ? x.changedFields.map(String) : [], reason: String(x.reason || ''), createdAt: x.createdAt };
  });
}

// ---------------------------------------------------------------------------------------------
// Record-based counting
// ---------------------------------------------------------------------------------------------

export interface MetricEvidence {
  uid: string;
  collectedAt: number;
  source: 'database_records';
  countedKinds: Record<string, { count: number; scanned: number; truncated: boolean; excluded: Record<string, number> }>;
  followersSource: 'userFollows_count_query' | 'unavailable';
  /** Metrics that cannot be produced without a server-validated event stream. */
  unavailable: string[];
}

export interface CollectedMetrics { metrics: MetricSnapshot; evidence: MetricEvidence }

const PAGE = 500;

async function scanAuthorRecords(collectionName: string, uid: string, maxDocs: number) {
  const rows: CountableRecord[] = [];
  let cursor: any = null;
  let truncated = false;
  for (;;) {
    const q = cursor
      ? query(collection(db, collectionName), where('authorId', '==', uid), orderBy('__name__'), startAfter(cursor), limit(PAGE))
      : query(collection(db, collectionName), where('authorId', '==', uid), orderBy('__name__'), limit(PAGE));
    const snap = await getDocs(q);
    snap.docs.forEach((d) => {
      const x = d.data() as any;
      rows.push({
        id: d.id, authorId: x.authorId, type: x.type, status: x.status, visibility: x.visibility,
        removed: x.status === 'removed' || x.isRemoved === true, hidden: x.isHidden === true || x.hidden === true,
        deletedAt: x.deletedAt, moderationStatus: x.moderationStatus, contentHash: x.contentHash ?? null,
      });
    });
    if (snap.size < PAGE) break;
    cursor = snap.docs[snap.docs.length - 1];
    if (rows.length >= maxDocs) { truncated = true; break; }
  }
  return { rows, truncated };
}

function toMillis(v: any): number | null {
  if (!v) return null;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  return null;
}

/**
 * Builds a metric snapshot for one creator from database records. A metric that cannot be produced
 * (read failure, scan cap reached, or no server event stream) is left `undefined` => evaluation reports
 * it as `unknown`, never as a pass.
 */
export async function collectCreatorMetrics(
  uid: string,
  profile: { createdAt?: any; accountStatus?: string; messagingRestricted?: boolean } | null,
  opts: { nowMs?: number; policy?: CountingPolicy; maxDocsPerKind?: number } = {},
): Promise<CollectedMetrics> {
  const nowMs = opts.nowMs ?? Date.now();
  const policy = opts.policy ?? DEFAULT_COUNTING_POLICY;
  const maxDocs = opts.maxDocsPerKind ?? 50_000;
  const metrics: MetricSnapshot = {};
  const counted: MetricEvidence['countedKinds'] = {};

  let followersSource: MetricEvidence['followersSource'] = 'unavailable';
  try {
    const c = await getCountFromServer(query(collection(db, 'userFollows'), where('followingId', '==', uid)));
    metrics.followers = c.data().count;
    followersSource = 'userFollows_count_query';
  } catch { /* leave unknown */ }

  const run = async (collectionName: string, kinds: Array<'posts' | 'videos' | 'reels' | 'stories'>) => {
    try {
      const { rows, truncated } = await scanAuthorRecords(collectionName, uid, maxDocs);
      for (const kind of kinds) {
        const r = countContent(kind, rows, uid, policy);
        counted[kind] = { count: r.count, scanned: rows.length, truncated, excluded: { ...r.excluded } };
        if (!truncated) metrics[kind] = r.count; // truncated => unknown, never a silent under-count
      }
    } catch { /* leave unknown */ }
  };
  await Promise.all([run('posts', ['posts', 'videos']), run('reels', ['reels']), run('stories', ['stories'])]);

  if (profile) {
    metrics.accountAgeDays = accountAgeDays(toMillis(profile.createdAt), nowMs) ?? undefined;
    metrics.goodStanding = profile.accountStatus === 'active' && !profile.messagingRestricted;
  }
  // qualifiedViews / watchTimeHours / engagements intentionally absent: they require a server-validated
  // event stream that does not exist in this package. They evaluate as `unknown`.

  return {
    metrics,
    evidence: {
      uid, collectedAt: nowMs, source: 'database_records', countedKinds: counted, followersSource,
      unavailable: ['qualifiedViews', 'watchTimeHours', 'engagements'],
    },
  };
}

export async function evaluateCreatorAgainstRuleSet(
  ruleSet: MonetizationRuleSet,
  uid: string,
  profile: Parameters<typeof collectCreatorMetrics>[1],
): Promise<{ evaluation: EligibilityEvaluation; evidence: MetricEvidence }> {
  const { metrics, evidence } = await collectCreatorMetrics(uid, profile);
  return { evaluation: evaluateEligibility(ruleSet, metrics), evidence };
}
