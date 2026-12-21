// node --experimental-strip-types --test tests/verification/monetization-rules.logic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  evaluateEligibility, validateRuleSet, createEmptyRuleSet, migrateLegacyPolicy, normalizeRuleSet,
  diffRuleSets, countContent, accountAgeDays, describeLogic, DEFAULT_COUNTING_POLICY,
} from '../../src/lib/monetizationRules.ts';

const rs = (over = {}, crit = {}) => {
  const r = createEmptyRuleSet();
  r.enabled = true;
  for (const [metric, v] of Object.entries(crit)) {
    const c = r.criteria.find((x) => x.metric === metric);
    Object.assign(c, v);
  }
  return Object.assign(r, over);
};

test('new rule set is OFF with every criterion disabled and no hidden thresholds', () => {
  const r = createEmptyRuleSet();
  assert.equal(r.enabled, false);
  assert.ok(r.criteria.length >= 10);
  assert.ok(r.criteria.every((c) => c.enabled === false && c.threshold === 0));
  assert.equal(evaluateEligibility(r, { followers: 999999 }).status, 'program_off');
});

test('program on but nothing enabled => no_criteria (never approves everyone)', () => {
  const r = rs();
  const e = evaluateEligibility(r, { followers: 10_000_000 });
  assert.equal(e.status, 'no_criteria');
});

test('boundary: threshold-1 fails, threshold passes, threshold+1 passes', () => {
  const r = rs({}, { followers: { enabled: true, threshold: 5000 } });
  assert.equal(evaluateEligibility(r, { followers: 4999 }).status, 'not_eligible');
  assert.equal(evaluateEligibility(r, { followers: 5000 }).status, 'eligible');
  assert.equal(evaluateEligibility(r, { followers: 5001 }).status, 'eligible');
  const c = evaluateEligibility(r, { followers: 4999 }).criteria.find((x) => x.metric === 'followers');
  assert.equal(c.current, 4999); assert.equal(c.required, 5000); assert.equal(c.remaining, 1); assert.match(c.reason, /1 more needed/);
});

test('threshold 0 is honoured (not replaced by a default)', () => {
  const r = rs({}, { followers: { enabled: true, threshold: 0 } });
  assert.equal(evaluateEligibility(r, { followers: 0 }).status, 'eligible');
  assert.deepEqual(validateRuleSet(r), []);
});

test('each criterion is independently enabled/disabled', () => {
  const r = rs({}, { followers: { enabled: true, threshold: 10 }, videos: { enabled: false, threshold: 100 } });
  const e = evaluateEligibility(r, { followers: 10, videos: 0 });
  assert.equal(e.status, 'eligible');
  assert.equal(e.criteria.find((c) => c.metric === 'videos').result, 'skipped');
});

test('separate counters: posts, videos, reels, stories are distinct criteria', () => {
  const r = rs({}, {
    followers: { enabled: true, threshold: 5000 }, posts: { enabled: true, threshold: 50 },
    videos: { enabled: true, threshold: 100 }, reels: { enabled: true, threshold: 50 }, stories: { enabled: true, threshold: 50 },
  });
  const ok = { followers: 5000, posts: 50, videos: 100, reels: 50, stories: 50 };
  assert.equal(evaluateEligibility(r, ok).status, 'eligible');
  for (const k of ['followers', 'posts', 'videos', 'reels', 'stories']) {
    const e = evaluateEligibility(r, { ...ok, [k]: ok[k] - 1 });
    assert.equal(e.status, 'not_eligible', k);
    assert.equal(e.criteria.filter((c) => c.result === 'fail').map((c) => c.metric).join(), k);
  }
});

test('AND (default) vs OR at the top level', () => {
  const crit = { posts: { enabled: true, threshold: 10 }, videos: { enabled: true, threshold: 10 } };
  assert.equal(evaluateEligibility(rs({ groupsOperator: 'AND' }, crit), { posts: 10, videos: 0 }).status, 'not_eligible');
  assert.equal(evaluateEligibility(rs({ groupsOperator: 'OR' }, crit), { posts: 10, videos: 0 }).status, 'eligible');
  assert.equal(evaluateEligibility(rs({ groupsOperator: 'OR' }, crit), { posts: 9, videos: 9 }).status, 'not_eligible');
});

test('groups: (posts OR videos OR reels) AND followers', () => {
  const r = rs({
    groupsOperator: 'AND',
    groups: [{ id: 'content', operator: 'OR', criterionIds: ['posts', 'videos', 'reels'] }],
  }, {
    followers: { enabled: true, threshold: 100 }, posts: { enabled: true, threshold: 50 },
    videos: { enabled: true, threshold: 20 }, reels: { enabled: true, threshold: 30 },
  });
  assert.equal(evaluateEligibility(r, { followers: 100, posts: 0, videos: 20, reels: 0 }).status, 'eligible');
  assert.equal(evaluateEligibility(r, { followers: 99, posts: 0, videos: 20, reels: 0 }).status, 'not_eligible');
  assert.equal(evaluateEligibility(r, { followers: 100, posts: 49, videos: 19, reels: 29 }).status, 'not_eligible');
  assert.match(describeLogic(r), /\(Normal posts OR Uploaded videos OR Reels\) AND Followers/);
});

test('disabled criterion inside a group is ignored; empty group does not block', () => {
  const r = rs({ groups: [{ id: 'g', operator: 'OR', criterionIds: ['videos'] }] }, {
    followers: { enabled: true, threshold: 1 }, videos: { enabled: false, threshold: 5 },
  });
  assert.equal(evaluateEligibility(r, { followers: 1 }).status, 'eligible');
});

test('unknown is never pass: missing metric => unknown; fail still wins under AND; OR pass beats unknown', () => {
  const crit = { followers: { enabled: true, threshold: 5 }, qualifiedViews: { enabled: true, threshold: 100 } };
  assert.equal(evaluateEligibility(rs({}, crit), { followers: 5 }).status, 'unknown');
  assert.equal(evaluateEligibility(rs({}, crit), { followers: 4 }).status, 'not_eligible');
  assert.equal(evaluateEligibility(rs({ groupsOperator: 'OR' }, crit), { followers: 5 }).status, 'eligible');
  assert.equal(evaluateEligibility(rs({ groupsOperator: 'OR' }, crit), { followers: 4 }).status, 'unknown');
  assert.equal(evaluateEligibility(rs({}, crit), { followers: 5, qualifiedViews: NaN }).status, 'unknown');
  assert.equal(evaluateEligibility(rs({}, crit), { followers: 5, qualifiedViews: '100' }).status, 'unknown');
});

test('boolean good-standing criterion', () => {
  const r = rs({}, { goodStanding: { enabled: true, threshold: 0 } });
  assert.equal(evaluateEligibility(r, { goodStanding: true }).status, 'eligible');
  assert.equal(evaluateEligibility(r, { goodStanding: false }).status, 'not_eligible');
  assert.equal(evaluateEligibility(r, {}).status, 'unknown');
});

test('validation: negatives, NaN, fractions, duplicates, bad groups, repeated metric', () => {
  const bad = rs({}, { followers: { enabled: true, threshold: -1 }, posts: { enabled: true, threshold: NaN }, videos: { enabled: true, threshold: 1.5 } });
  const paths = validateRuleSet(bad).map((i) => i.path).join('|');
  assert.match(paths, /criteria\[0\]\.threshold/); assert.match(paths, /criteria\[1\]\.threshold/); assert.match(paths, /criteria\[2\]\.threshold/);
  const dup = rs({ groups: [{ id: 'g', operator: 'AND', criterionIds: ['nope'] }, { id: 'g', operator: 'XOR', criterionIds: [] }] });
  const m = validateRuleSet(dup).map((i) => i.message).join('|');
  assert.match(m, /Unknown criterion/); assert.match(m, /Duplicate group/); assert.match(m, /AND or OR/);
  const twice = rs(); twice.criteria.push({ id: 'followers2', metric: 'followers', enabled: true, threshold: 1 });
  assert.match(validateRuleSet(twice).map((i) => i.message).join('|'), /one criterion per metric/);
  assert.deepEqual(validateRuleSet(rs({}, { watchTimeHours: { enabled: true, threshold: 2.5 } })), []);
});

test('legacy migration preserves existing followers rule only, program flag and version; null-safe', () => {
  const m = migrateLegacyPolicy({ monetizationEnabled: true, minFollowers: 1234, policyVersion: 7 });
  assert.equal(m.enabled, true); assert.equal(m.version, 7);
  assert.deepEqual(m.criteria.filter((c) => c.enabled).map((c) => [c.metric, c.threshold]), [['followers', 1234]]);
  assert.equal(migrateLegacyPolicy(null).enabled, false);
  assert.equal(migrateLegacyPolicy({ monetizationEnabled: 'yes', minFollowers: -5 }).criteria.filter((c) => c.enabled).length, 0);
});

test('normalizeRuleSet drops junk and never invents thresholds', () => {
  const n = normalizeRuleSet({ enabled: true, version: 3.5, criteria: [{ id: 'a', metric: 'followers', enabled: true, threshold: -4 }, { id: 'b', metric: 'bogus' }, null], groups: [{ id: 'g', operator: 'weird', criterionIds: ['a', 5] }] });
  assert.equal(n.version, 0); assert.equal(n.criteria.length, 1); assert.equal(n.criteria[0].threshold, 0);
  assert.equal(n.groups[0].operator, 'AND'); assert.deepEqual(n.groups[0].criterionIds, ['a']);
  assert.equal(normalizeRuleSet(undefined).enabled, false);
});

test('diffRuleSets lists changed fields for the history record', () => {
  const a = rs({}, { followers: { enabled: true, threshold: 10 } });
  const b = structuredClone(a); b.criteria.find((c) => c.metric === 'followers').threshold = 20; b.criteria.find((c) => c.metric === 'posts').enabled = true; b.groupsOperator = 'OR';
  assert.deepEqual(diffRuleSets(a, b).sort(), ['criteria.followers.threshold', 'criteria.posts.enabled', 'groupsOperator'].sort());
  assert.deepEqual(diffRuleSets(null, a), ['created']);
  assert.deepEqual(diffRuleSets(a, structuredClone(a)), []);
});

test('countContent: posts exclude videos, drafts, removed, non-public, moderated, duplicates', () => {
  const recs = [
    { id: '1', authorId: 'u', type: 'text', status: 'published', visibility: 'public' },
    { id: '1', authorId: 'u', type: 'text', status: 'published', visibility: 'public' }, // duplicate id
    { id: '2', authorId: 'u', type: 'image', status: 'published', visibility: 'public', contentHash: 'h' },
    { id: '3', authorId: 'u', type: 'image', status: 'published', visibility: 'public', contentHash: 'h' }, // duplicate hash
    { id: '4', authorId: 'u', type: 'video', status: 'published', visibility: 'public' }, // video, not a normal post
    { id: '5', authorId: 'u', type: 'text', status: 'draft', visibility: 'public' },
    { id: '6', authorId: 'u', type: 'text', status: 'removed', visibility: 'public' },
    { id: '7', authorId: 'u', type: 'text', status: 'published', visibility: 'followers' },
    { id: '8', authorId: 'u', type: 'text', status: 'published', visibility: 'public', hidden: true },
    { id: '9', authorId: 'u', type: 'text', status: 'published', visibility: 'public', moderationStatus: 'flagged' },
    { id: '10', authorId: 'u', type: 'text', status: 'published', visibility: 'public', deletedAt: 123 },
    { id: '11', authorId: 'other', type: 'text', status: 'published', visibility: 'public' },
    { id: '12', authorId: 'u', type: 'poll', status: 'published', visibility: 'public' },
  ];
  const posts = countContent('posts', recs, 'u');
  assert.equal(posts.count, 2);
  assert.deepEqual(posts.excluded, { duplicateId: 1, duplicateHash: 1, notPublished: 2, notPublic: 1, moderated: 3, wrongType: 2, wrongAuthor: 1 });
  assert.equal(countContent('videos', recs, 'u').count, 1);
});

test('countContent: reels active only; stories honour expired/archived policy; deleted never counts', () => {
  const reels = [{ id: 'a', status: 'active', visibility: 'public' }, { id: 'b', status: 'draft' }, { id: 'c', status: 'removed' }, { id: 'd', status: 'active', visibility: 'only_me' }];
  assert.equal(countContent('reels', reels, 'u').count, 1);
  const stories = [{ id: 's1', status: 'active', visibility: 'public' }, { id: 's2', status: 'expired', visibility: 'public' }, { id: 's3', status: 'archived', visibility: 'public' }, { id: 's4', status: 'deleted', visibility: 'public' }];
  assert.equal(countContent('stories', stories, 'u').count, 3);
  assert.equal(countContent('stories', stories, 'u', { ...DEFAULT_COUNTING_POLICY, countExpiredStories: false }).count, 1);
  assert.equal(countContent('posts', [], 'u').count, 0);
  assert.equal(countContent('posts', [null, {}, undefined], 'u').count, 0);
});

test('countContent is order-independent and idempotent on large input', () => {
  const recs = Array.from({ length: 20000 }, (_, i) => ({ id: String(i % 15000), authorId: 'u', type: 'text', status: 'published', visibility: 'public' }));
  const a = countContent('posts', recs, 'u');
  const b = countContent('posts', [...recs].reverse(), 'u');
  assert.equal(a.count, 15000); assert.equal(a.count, b.count); assert.equal(a.excluded.duplicateId, 5000);
});

test('accountAgeDays', () => {
  assert.equal(accountAgeDays(0, 86_400_000 * 3 + 5), 3);
  assert.equal(accountAgeDays(1000, 0), 0);
  assert.equal(accountAgeDays(null, 5), null);
});

test('user/admin copies of the engine stay identical (drift guard)', () => {
  const a = fs.readFileSync(new URL('../../src/lib/monetizationRules.ts', import.meta.url));
  const p = new URL('../../admin/src/lib/monetizationRules.ts', import.meta.url);
  assert.ok(fs.existsSync(p), 'admin copy missing');
  assert.ok(a.equals(fs.readFileSync(p)), 'admin/src/lib/monetizationRules.ts drifted from src/lib');
});

test('proposed server copy of the engine stays identical (drift guard)', () => {
  const a = fs.readFileSync(new URL('../../src/lib/monetizationRules.ts', import.meta.url));
  const b = fs.readFileSync(new URL('../../proposed_server/functions/src/monetizationRules.ts', import.meta.url));
  assert.ok(a.equals(b), 'proposed_server copy drifted');
});

test('static guards: fail-closed defaults, no invented share/threshold, atomic history, no hidden clamps', () => {
  const m = fs.readFileSync(new URL('../../src/lib/monetization.ts', import.meta.url), 'utf8');
  const block = m.slice(m.indexOf('export const DEFAULT_MONETIZATION_POLICY'), m.indexOf('};', m.indexOf('export const DEFAULT_MONETIZATION_POLICY')));
  assert.match(block, /monetizationEnabled: false/);
  assert.match(block, /revenueShareEnabled: false/);
  assert.match(block, /creatorSharePct: 0/); assert.match(block, /platformSharePct: 0/);
  assert.match(block, /minFollowers: 0/); assert.match(block, /minPayoutUsd: 0/);
  assert.match(block, /payoutMethodsEnabled: \[\]/);
  assert.doesNotMatch(block, /1,000|1000|55|45/);
  // history record must be written inside the policy transaction (MON-07)
  const fn = m.slice(m.indexOf('export async function savePolicyWithHistory'));
  const tx = fn.slice(fn.indexOf('runTransaction'), fn.indexOf('return result ?'));
  assert.match(tx, /policyChangeHistory/);
  const admin = fs.readFileSync(new URL('../../admin/src/components/admin/AdminMonetizationAdsFinanceSection.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(admin, /Math\.max\(100, Number\(minFollowers\)/);
  assert.doesNotMatch(admin, /\|\| 1000\)|\|\| 55\)/);
});

test('admin copies of monetization libs match the user copies', () => {
  for (const f of ['monetization.ts', 'monetizationProgram.ts', 'monetizationRules.ts']) {
    const a = fs.readFileSync(new URL('../../src/lib/' + f, import.meta.url));
    const b = fs.readFileSync(new URL('../../admin/src/lib/' + f, import.meta.url));
    assert.ok(a.equals(b), f + ' drifted between src/lib and admin/src/lib');
  }
});
