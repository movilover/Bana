/**
 * Phase 02 — Admin-configurable monetization eligibility engine (PURE logic).
 *
 * No imports, no Firebase, no clock, no randomness: the same module is copied verbatim to
 * `admin/src/lib/` (drift-checked by tests) and is the reference implementation for the
 * proposed server evaluator in `proposed_server/`.
 *
 * Design rules:
 *  - There are NO built-in universal thresholds. Every criterion carries its own admin-set
 *    `enabled` flag and `threshold`. A threshold of 0 is valid and is never silently replaced.
 *  - Three-valued logic: a criterion is pass | fail | unknown. `unknown` (metric unavailable)
 *    is never treated as pass. AND: any fail -> fail, else any unknown -> unknown, else pass.
 *    OR: any pass -> pass, else any unknown -> unknown, else fail.
 *  - An empty set of enabled criteria is `no_criteria` (NOT eligible) so a misconfigured
 *    program can never approve everyone.
 */

export type MonetizationMetricKey =
  | 'followers'
  | 'posts'
  | 'videos'
  | 'reels'
  | 'stories'
  | 'accountAgeDays'
  | 'qualifiedViews'
  | 'watchTimeHours'
  | 'engagements'
  | 'goodStanding';

export type LogicOperator = 'AND' | 'OR';

/** Metrics that are plain counts/numbers compared with `>=`. `goodStanding` is a boolean that must be true. */
export const NUMERIC_METRICS: readonly MonetizationMetricKey[] = [
  'followers', 'posts', 'videos', 'reels', 'stories',
  'accountAgeDays', 'qualifiedViews', 'watchTimeHours', 'engagements',
];

export const METRIC_CATALOG: Record<MonetizationMetricKey, { label: string; unit: string; kind: 'number' | 'boolean'; description: string }> = {
  followers: { label: 'Followers', unit: 'followers', kind: 'number', description: 'Distinct accounts following the creator (active accounts only).' },
  posts: { label: 'Normal posts', unit: 'posts', kind: 'number', description: 'Published public text/image/gallery posts (videos are counted separately).' },
  videos: { label: 'Uploaded videos', unit: 'videos', kind: 'number', description: 'Published public video posts.' },
  reels: { label: 'Reels', unit: 'reels', kind: 'number', description: 'Active public Reels.' },
  stories: { label: 'Stories posted', unit: 'stories', kind: 'number', description: 'Stories posted (expired/archived count only if the counting policy says so).' },
  accountAgeDays: { label: 'Account age', unit: 'days', kind: 'number', description: 'Days since the account was created.' },
  qualifiedViews: { label: 'Qualified views', unit: 'views', kind: 'number', description: 'Server-validated views meeting the watch-time rule. Unavailable until a server event stream exists.' },
  watchTimeHours: { label: 'Watch time', unit: 'hours', kind: 'number', description: 'Server-validated watch time. Unavailable until a server event stream exists.' },
  engagements: { label: 'Engagements', unit: 'engagements', kind: 'number', description: 'Reactions/comments/shares from other, non-flagged accounts. Unavailable until server-validated.' },
  goodStanding: { label: 'Account in good standing', unit: '', kind: 'boolean', description: 'Active account with no open restriction.' },
};

export interface MonetizationCriterion {
  id: string;
  metric: MonetizationMetricKey;
  label?: string;
  /** Independent switch. Disabled criteria are ignored entirely. */
  enabled: boolean;
  /** Admin-set minimum. Ignored for boolean metrics. 0 is a valid value. */
  threshold: number;
}

export interface MonetizationGroup {
  id: string;
  label?: string;
  operator: LogicOperator;
  criterionIds: string[];
}

export interface MonetizationRuleSet {
  /** Master switch for the eligibility program. */
  enabled: boolean;
  /** Monotonic; bumped on every publish. */
  version: number;
  criteria: MonetizationCriterion[];
  /**
   * Optional groups. Each group combines its own criteria with its operator; the groups are then
   * combined with `groupsOperator`. Enabled criteria that belong to no group are combined with
   * `groupsOperator` alongside the groups. With no groups at all, every enabled criterion is
   * combined with `groupsOperator`.
   */
  groups: MonetizationGroup[];
  groupsOperator: LogicOperator;
}

export type MetricValue = number | boolean | null | undefined;
export type MetricSnapshot = Partial<Record<MonetizationMetricKey, MetricValue>>;

export type CriterionResult = 'pass' | 'fail' | 'unknown' | 'skipped';
export type EligibilityStatus = 'eligible' | 'not_eligible' | 'unknown' | 'program_off' | 'no_criteria';

export interface CriterionEvaluation {
  id: string;
  metric: MonetizationMetricKey;
  label: string;
  enabled: boolean;
  current: number | boolean | null;
  required: number | true;
  result: CriterionResult;
  reason: string;
  /** For numeric criteria: how much is still missing (0 when met, null when unknown). */
  remaining: number | null;
}

export interface GroupEvaluation {
  id: string;
  label: string;
  operator: LogicOperator;
  result: 'pass' | 'fail' | 'unknown';
}

export interface EligibilityEvaluation {
  ruleSetVersion: number;
  status: EligibilityStatus;
  logic: string;
  criteria: CriterionEvaluation[];
  groups: GroupEvaluation[];
  summary: string;
}

type Tri = 'pass' | 'fail' | 'unknown';

function combine(op: LogicOperator, parts: Tri[]): Tri {
  if (parts.length === 0) return 'unknown';
  if (op === 'AND') {
    if (parts.includes('fail')) return 'fail';
    if (parts.includes('unknown')) return 'unknown';
    return 'pass';
  }
  if (parts.includes('pass')) return 'pass';
  if (parts.includes('unknown')) return 'unknown';
  return 'fail';
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function evaluateCriterion(c: MonetizationCriterion, metrics: MetricSnapshot): CriterionEvaluation {
  const meta = METRIC_CATALOG[c.metric];
  const label = c.label?.trim() || meta?.label || c.metric;
  const base = { id: c.id, metric: c.metric, label, enabled: c.enabled };
  if (!meta) {
    return { ...base, current: null, required: c.threshold, result: 'unknown', reason: `Unsupported metric "${c.metric}".`, remaining: null };
  }
  if (!c.enabled) {
    return { ...base, current: null, required: meta.kind === 'boolean' ? true : c.threshold, result: 'skipped', reason: 'Criterion is disabled by the admin.', remaining: null };
  }
  const raw = metrics[c.metric];
  if (meta.kind === 'boolean') {
    if (typeof raw !== 'boolean') {
      return { ...base, current: null, required: true, result: 'unknown', reason: `${label} could not be determined.`, remaining: null };
    }
    return raw
      ? { ...base, current: true, required: true, result: 'pass', reason: `${label}: met.`, remaining: 0 }
      : { ...base, current: false, required: true, result: 'fail', reason: `${label}: not met.`, remaining: null };
  }
  if (!isFiniteNumber(raw)) {
    return { ...base, current: null, required: c.threshold, result: 'unknown', reason: `${label} is not available from verified records yet.`, remaining: null };
  }
  if (!isFiniteNumber(c.threshold)) {
    return { ...base, current: raw, required: c.threshold, result: 'unknown', reason: `${label} has an invalid threshold.`, remaining: null };
  }
  if (raw >= c.threshold) {
    return { ...base, current: raw, required: c.threshold, result: 'pass', reason: `${label}: ${raw} of ${c.threshold} required.`, remaining: 0 };
  }
  return { ...base, current: raw, required: c.threshold, result: 'fail', reason: `${label}: ${raw} of ${c.threshold} required (${c.threshold - raw} more needed).`, remaining: c.threshold - raw };
}

export function describeLogic(rs: MonetizationRuleSet): string {
  const byId = new Map(rs.criteria.map((c) => [c.id, c] as const));
  const enabledIds = new Set(rs.criteria.filter((c) => c.enabled).map((c) => c.id));
  const name = (id: string) => METRIC_CATALOG[byId.get(id)!.metric]?.label ?? id;
  const grouped = new Set<string>();
  const parts: string[] = [];
  for (const g of rs.groups) {
    const ids = g.criterionIds.filter((id) => enabledIds.has(id));
    ids.forEach((id) => grouped.add(id));
    if (ids.length) parts.push(`(${ids.map(name).join(` ${g.operator} `)})`);
  }
  for (const c of rs.criteria) if (c.enabled && !grouped.has(c.id)) parts.push(name(c.id));
  return parts.length ? parts.join(` ${rs.groupsOperator} `) : '(no enabled criteria)';
}

/** Evaluate a rule set against a metric snapshot. Pure. */
export function evaluateEligibility(rs: MonetizationRuleSet, metrics: MetricSnapshot): EligibilityEvaluation {
  const criteria = rs.criteria.map((c) => evaluateCriterion(c, metrics));
  const logic = describeLogic(rs);
  const done = (status: EligibilityStatus, summary: string, groups: GroupEvaluation[] = []): EligibilityEvaluation => ({
    ruleSetVersion: rs.version, status, logic, criteria, groups, summary,
  });

  if (!rs.enabled) return done('program_off', 'The monetization program is switched off.');
  const active = criteria.filter((c) => c.enabled);
  if (active.length === 0) return done('no_criteria', 'No criteria are enabled, so nobody can qualify until the admin enables at least one.');

  const resultById = new Map(criteria.map((c) => [c.id, c.result as Tri] as const));
  const enabledIds = new Set(active.map((c) => c.id));
  const groupEvals: GroupEvaluation[] = [];
  const grouped = new Set<string>();
  const top: Tri[] = [];

  for (const g of rs.groups) {
    const ids = g.criterionIds.filter((id) => enabledIds.has(id));
    ids.forEach((id) => grouped.add(id));
    if (ids.length === 0) continue;
    const r = combine(g.operator, ids.map((id) => resultById.get(id) as Tri));
    groupEvals.push({ id: g.id, label: g.label || g.id, operator: g.operator, result: r });
    top.push(r);
  }
  for (const c of active) if (!grouped.has(c.id)) top.push(c.result as Tri);

  const overall = combine(rs.groupsOperator, top);
  if (overall === 'pass') return done('eligible', 'All required conditions are met.', groupEvals);
  if (overall === 'fail') return done('not_eligible', 'Some required conditions are not met yet.', groupEvals);
  return done('unknown', 'Some conditions could not be checked from verified records, so eligibility is undetermined.', groupEvals);
}

// ---------------------------------------------------------------------------------------------
// Validation (no hidden clamps: invalid input is reported, valid input is stored as given)
// ---------------------------------------------------------------------------------------------

export interface RuleSetIssue { path: string; message: string }

export function validateRuleSet(rs: MonetizationRuleSet): RuleSetIssue[] {
  const issues: RuleSetIssue[] = [];
  const push = (path: string, message: string) => issues.push({ path, message });
  if (typeof rs.enabled !== 'boolean') push('enabled', 'Must be true or false.');
  if (!Number.isInteger(rs.version) || rs.version < 0) push('version', 'Must be a non-negative integer.');
  if (rs.groupsOperator !== 'AND' && rs.groupsOperator !== 'OR') push('groupsOperator', 'Must be AND or OR.');
  const ids = new Set<string>();
  (rs.criteria || []).forEach((c, i) => {
    const p = `criteria[${i}]`;
    if (!c.id || typeof c.id !== 'string') push(`${p}.id`, 'Id is required.');
    else if (ids.has(c.id)) push(`${p}.id`, `Duplicate criterion id "${c.id}".`);
    else ids.add(c.id);
    const meta = METRIC_CATALOG[c.metric];
    if (!meta) { push(`${p}.metric`, `Unsupported metric "${c.metric}".`); return; }
    if (typeof c.enabled !== 'boolean') push(`${p}.enabled`, 'Must be true or false.');
    if (meta.kind === 'number') {
      if (!isFiniteNumber(c.threshold) || c.threshold < 0) push(`${p}.threshold`, 'Must be a number that is 0 or greater.');
      else if (!Number.isInteger(c.threshold) && c.metric !== 'watchTimeHours') push(`${p}.threshold`, 'Must be a whole number.');
    }
  });
  const metricSeen = new Map<MonetizationMetricKey, number>();
  (rs.criteria || []).forEach((c) => metricSeen.set(c.metric, (metricSeen.get(c.metric) || 0) + 1));
  metricSeen.forEach((n, m) => { if (n > 1) push('criteria', `Metric "${m}" is used by ${n} criteria; use one criterion per metric.`); });
  const gIds = new Set<string>();
  (rs.groups || []).forEach((g, i) => {
    const p = `groups[${i}]`;
    if (!g.id) push(`${p}.id`, 'Id is required.');
    else if (gIds.has(g.id)) push(`${p}.id`, `Duplicate group id "${g.id}".`);
    else gIds.add(g.id);
    if (g.operator !== 'AND' && g.operator !== 'OR') push(`${p}.operator`, 'Must be AND or OR.');
    (g.criterionIds || []).forEach((cid) => { if (!ids.has(cid)) push(`${p}.criterionIds`, `Unknown criterion "${cid}".`); });
  });
  return issues;
}

/** Fields that changed between two rule sets (for the immutable history record). */
export function diffRuleSets(before: MonetizationRuleSet | null, after: MonetizationRuleSet): string[] {
  if (!before) return ['created'];
  const changed: string[] = [];
  if (before.enabled !== after.enabled) changed.push('enabled');
  if (before.groupsOperator !== after.groupsOperator) changed.push('groupsOperator');
  if (JSON.stringify(before.groups) !== JSON.stringify(after.groups)) changed.push('groups');
  const b = new Map(before.criteria.map((c) => [c.id, c] as const));
  const a = new Map(after.criteria.map((c) => [c.id, c] as const));
  a.forEach((c, id) => {
    const o = b.get(id);
    if (!o) changed.push(`criteria.${id}:added`);
    else {
      if (o.enabled !== c.enabled) changed.push(`criteria.${id}.enabled`);
      if (o.threshold !== c.threshold) changed.push(`criteria.${id}.threshold`);
      if (o.metric !== c.metric) changed.push(`criteria.${id}.metric`);
    }
  });
  b.forEach((_, id) => { if (!a.has(id)) changed.push(`criteria.${id}:removed`); });
  return changed;
}

// ---------------------------------------------------------------------------------------------
// Defaults and backward-compatible migration
// ---------------------------------------------------------------------------------------------

/**
 * A brand-new rule set: program OFF, every metric present but DISABLED with threshold 0.
 * Nothing is required until an admin turns a criterion on and sets its value.
 */
export function createEmptyRuleSet(): MonetizationRuleSet {
  return {
    enabled: false,
    version: 0,
    groupsOperator: 'AND',
    groups: [],
    criteria: (Object.keys(METRIC_CATALOG) as MonetizationMetricKey[]).map((metric) => ({
      id: metric, metric, enabled: false, threshold: 0,
    })),
  };
}

/** Subset of the legacy `MonetizationPolicy` needed for migration (kept structural to stay import-free). */
export interface LegacyPolicyLike {
  monetizationEnabled?: boolean;
  minFollowers?: number;
  policyVersion?: number;
}

/**
 * Preserve current behaviour: the legacy policy only ever enforced `minFollowers`. The migrated rule set
 * enables exactly that one criterion with the admin's existing value and nothing else. Never destructive:
 * the legacy document is left untouched.
 */
export function migrateLegacyPolicy(legacy: LegacyPolicyLike | null | undefined): MonetizationRuleSet {
  const rs = createEmptyRuleSet();
  if (!legacy) return rs;
  rs.enabled = legacy.monetizationEnabled === true;
  rs.version = Number.isInteger(legacy.policyVersion) ? (legacy.policyVersion as number) : 0;
  const f = rs.criteria.find((c) => c.metric === 'followers');
  if (f && isFiniteNumber(legacy.minFollowers) && legacy.minFollowers >= 0) {
    f.enabled = true;
    f.threshold = legacy.minFollowers;
  }
  return rs;
}

/** Defensive parse of a stored document; invalid pieces are dropped, never invented. */
export function normalizeRuleSet(raw: any): MonetizationRuleSet {
  const base = createEmptyRuleSet();
  if (!raw || typeof raw !== 'object') return base;
  const criteria: MonetizationCriterion[] = Array.isArray(raw.criteria)
    ? raw.criteria
        .filter((c: any) => c && typeof c.id === 'string' && METRIC_CATALOG[c.metric as MonetizationMetricKey])
        .map((c: any) => ({
          id: c.id, metric: c.metric,
          ...(typeof c.label === 'string' ? { label: c.label } : {}), // never emit `label: undefined` (Firestore rejects undefined)
          enabled: c.enabled === true,
          threshold: isFiniteNumber(c.threshold) && c.threshold >= 0 ? c.threshold : 0,
        }))
    : base.criteria;
  const groups: MonetizationGroup[] = Array.isArray(raw.groups)
    ? raw.groups
        .filter((g: any) => g && typeof g.id === 'string')
        .map((g: any) => ({
          id: g.id, ...(typeof g.label === 'string' ? { label: g.label } : {}),
          operator: g.operator === 'OR' ? 'OR' : 'AND',
          criterionIds: Array.isArray(g.criterionIds) ? g.criterionIds.filter((x: any) => typeof x === 'string') : [],
        }))
    : [];
  return {
    enabled: raw.enabled === true,
    version: Number.isInteger(raw.version) && raw.version >= 0 ? raw.version : 0,
    groupsOperator: raw.groupsOperator === 'OR' ? 'OR' : 'AND',
    criteria, groups,
  };
}

// ---------------------------------------------------------------------------------------------
// Content counting policy (the rule that decides what a "post/video/Reel/Story" is)
// ---------------------------------------------------------------------------------------------

export interface CountableRecord {
  id: string;
  authorId?: string;
  /** posts: 'text' | 'image' | 'gallery' | 'video' | 'voice' | 'poll' | 'shared' */
  type?: string;
  status?: string;
  visibility?: string;
  /** Moderation / lifecycle markers that always exclude a record. */
  removed?: boolean;
  hidden?: boolean;
  deletedAt?: unknown;
  moderationStatus?: string;
  /** Optional stable content fingerprint for duplicate detection. */
  contentHash?: string | null;
}

export interface CountingPolicy {
  /** Only public items count when true. */
  requirePublic: boolean;
  /** Count Stories whose status is expired/archived (they were genuinely posted). */
  countExpiredStories: boolean;
  /** Post types counted as "normal posts". Videos are never in this list. */
  normalPostTypes: string[];
  /** Treat records with identical non-empty contentHash as one. */
  dedupeByContentHash: boolean;
}

/** Conservative, documented defaults for COUNTING (not thresholds): published + public, hashes de-duplicated. */
export const DEFAULT_COUNTING_POLICY: CountingPolicy = {
  requirePublic: true,
  countExpiredStories: true,
  normalPostTypes: ['text', 'image', 'gallery'],
  dedupeByContentHash: true,
};

export interface CountResult {
  count: number;
  excluded: { duplicateId: number; duplicateHash: number; notPublished: number; notPublic: number; moderated: number; wrongType: number; wrongAuthor: number };
}

export type ContentKind = 'posts' | 'videos' | 'reels' | 'stories';

const POST_PUBLISHED = new Set(['published']);
const REEL_ACTIVE = new Set(['active']);

/**
 * Count genuine content for one creator from raw records. Pure, idempotent, order-independent.
 * Excludes: duplicate ids, duplicate hashes (optional), drafts/removed, non-public (optional),
 * hidden/moderated/deleted, other authors, and the wrong type.
 */
export function countContent(kind: ContentKind, records: CountableRecord[], authorId: string, policy: CountingPolicy = DEFAULT_COUNTING_POLICY): CountResult {
  const ex = { duplicateId: 0, duplicateHash: 0, notPublished: 0, notPublic: 0, moderated: 0, wrongType: 0, wrongAuthor: 0 };
  const seenIds = new Set<string>();
  const seenHashes = new Set<string>();
  let count = 0;
  for (const r of records) {
    if (!r || !r.id) continue;
    if (seenIds.has(r.id)) { ex.duplicateId++; continue; }
    seenIds.add(r.id);
    if (r.authorId !== undefined && r.authorId !== authorId) { ex.wrongAuthor++; continue; }
    if (r.removed || r.hidden || r.deletedAt || (r.moderationStatus && r.moderationStatus !== 'clean' && r.moderationStatus !== 'approved')) { ex.moderated++; continue; }
    if (kind === 'posts' && !(policy.normalPostTypes.includes(String(r.type)))) { ex.wrongType++; continue; }
    if (kind === 'videos' && r.type !== 'video') { ex.wrongType++; continue; }
    if (kind === 'posts' || kind === 'videos') {
      if (!POST_PUBLISHED.has(String(r.status))) { ex.notPublished++; continue; }
    } else if (kind === 'reels') {
      if (!REEL_ACTIVE.has(String(r.status))) { ex.notPublished++; continue; }
    } else {
      const st = String(r.status ?? 'active');
      const ok = st === 'active' || (policy.countExpiredStories && (st === 'expired' || st === 'archived'));
      if (!ok) { ex.notPublished++; continue; }
    }
    if (policy.requirePublic && r.visibility !== undefined && r.visibility !== 'public') { ex.notPublic++; continue; }
    if (policy.dedupeByContentHash && r.contentHash) {
      if (seenHashes.has(r.contentHash)) { ex.duplicateHash++; continue; }
      seenHashes.add(r.contentHash);
    }
    count++;
  }
  return { count, excluded: ex };
}

/** Whole days between two epoch-millisecond values (never negative). */
export function accountAgeDays(createdAtMs: number | null | undefined, nowMs: number): number | null {
  if (!isFiniteNumber(createdAtMs) || !isFiniteNumber(nowMs)) return null;
  return Math.max(0, Math.floor((nowMs - createdAtMs) / 86_400_000));
}
