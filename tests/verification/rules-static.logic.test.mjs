// OFFLINE static checks of firestore.rules / storage.rules / functions / indexes. These do NOT evaluate rules
// (that needs the Firebase emulator: `npm run test:rules` on a networked machine). They catch syntax drift, missing
// collections (default-deny breakage), undefined helper functions and regressions of the security-critical patterns.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');
const storage = fs.readFileSync('storage.rules', 'utf8');
const strip = (s) => s.replace(/\/\/.*$/gm, '');
const code = strip(rules);
const block = (name) => { const i = code.indexOf(`match /${name}/{`); assert.ok(i >= 0, `no match block for ${name}`); let d = 0, j = code.indexOf('{', code.indexOf('}', i)); const st = j; for (; j < code.length; j++) { if (code[j] === '{') d++; else if (code[j] === '}') { d--; if (d === 0) break; } } return code.slice(st, j + 1); };

test('rules files are structurally sound (balanced braces/parens, version, default-deny first)', () => {
  for (const [n, t] of [['firestore.rules', code], ['storage.rules', strip(storage)]]) {
    const clean = t.replace(/'(?:[^'\\]|\\.)*'/g, "''");
    for (const [o, c] of [['{', '}'], ['(', ')'], ['[', ']']]) assert.equal(clean.split(o).length, clean.split(c).length, `${n}: unbalanced ${o}${c}`);
    assert.match(t, /rules_version\s*=\s*'2'/);
  }
  assert.match(code, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('every helper function called in firestore.rules is defined', () => {
  const defined = new Set([...code.matchAll(/function\s+([A-Za-z_]\w*)\s*\(/g)].map((m) => m[1]));
  const builtins = new Set(['exists', 'get', 'getAfter', 'string', 'int', 'float', 'bool', 'duration', 'timestamp', 'path', 'debug', 'existsAfter', 'latlng', 'hashing', 'math', 'bytes', 'if', 'match', 'allow', 'function', 'return', 'in', 'is']);
  const calls = new Set([...code.matchAll(/(?<![.\w$])([A-Za-z_]\w*)\s*\(/g)].map((m) => m[1]));
  const undefinedCalls = [...calls].filter((c) => !defined.has(c) && !builtins.has(c));
  assert.deepEqual(undefinedCalls, []);
});

test('every collection the app reads/writes has a rule (otherwise default-deny breaks the feature)', () => {
  const matched = new Set([...code.matchAll(/match\s+\/([A-Za-z0-9_]+)\/\{/g)].map((m) => m[1]));
  const used = new Set();
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? walk(d + '/' + x.name) : [d + '/' + x.name]));
  const re = /(?:collection|doc|collectionGroup)\(\s*db\s*,\s*['"]([A-Za-z0-9_]+)['"]/g;
  for (const f of [...walk('src'), ...walk('admin/src')].filter((x) => /\.tsx?$/.test(x))) for (const m of fs.readFileSync(f, 'utf8').matchAll(re)) used.add(m[1]);
  ['monetizationRuleSets', 'monetizationRuleSetHistory', 'storyHighlights', 'adminSettings', 'revenueSourceHistory', 'eligibilitySnapshots'].forEach((c) => used.add(c));
  assert.deepEqual([...used].filter((c) => !matched.has(c)).sort(), []);
});

test('money & server-only collections: no client write path', () => {
  assert.match(block('payoutRequests'), /allow create: if false/);
  assert.match(block('financialTransactions'), /allow update, delete: if false/);
  assert.match(block('eligibilitySnapshots'), /allow create, update, delete: if false/);
  assert.match(block('monetizationRuleSetHistory'), /allow update, delete: if false/);
  assert.match(block('monetizationRuleSets'), /allow delete: if false/);
  for (const c of ['payoutRequests', 'creatorEarnings', 'earningEvents', 'financialTransactions']) assert.doesNotMatch(block(c), /allow (create|update|write)[^;]*:\s*if (true|isSignedIn\(\));/);
  for (const c of ['monetizationRuleSets', 'monetizationRuleSetHistory', 'storyHighlights', 'eligibilitySnapshots', 'revenueSourceHistory']) assert.doesNotMatch(block(c), /allow (create|update|delete|write)[^;]*:\s*if true;/);
});

test('Highlights: writes force audience only_me; reads use the server-computed audience and block checks', () => {
  const b = block('storyHighlights');
  assert.match(b, /allow create:[\s\S]*incoming\(\)\.visibility == 'only_me'/);
  assert.match(b, /incoming\(\)\.keys\(\)\.hasOnly\(\[/);
  assert.match(b, /hasOnly\(\['order', 'updatedAt'\]\)/);
  assert.match(code, /function canViewHighlight[\s\S]*pairBlocked[\s\S]*areFriends/);
});

test('notifications: anti-spoofing constraints present (actor, type list, in-app link, size caps, block check)', () => {
  const b = block('notifications');
  for (const needle of ['incoming().actorId == request.auth.uid', "incoming().type in [", 'incoming().linkUrl.matches', 'incoming().body.size() <= 500', 'pairBlocked(request.auth.uid, incoming().recipientId)']) assert.ok(b.includes(needle), needle);
});

test('commentDislikes rule exists with deterministic id', () => assert.match(block('commentDislikes'), /dislikeId == incoming\(\)\.commentId \+ '_' \+ request\.auth\.uid/));

test('KNOWN GAP (documented): stories read rule still allows any signed-in user — guard so a future fix is deliberate', () => {
  assert.match(block('stories'), /allow get, list: if resource\.data\.visibility == 'public' \|\| isSignedIn\(\);/);
});

test('indexes JSON is valid and has no duplicates', () => {
  const j = JSON.parse(fs.readFileSync('firestore.indexes.json', 'utf8'));
  const keys = j.indexes.map((i) => i.collectionGroup + '|' + i.queryScope + '|' + i.fields.map((f) => f.fieldPath + ':' + (f.order || f.arrayConfig)).join(','));
  assert.equal(new Set(keys).size, keys.length);
});

test('server (functions) is fail-closed for monetization and uses the shared rule engine', () => {
  const f = fs.readFileSync('functions/src/index.ts', 'utf8');
  assert.match(f, /monetizationEnabled = pol\.monetizationEnabled === true/);
  assert.match(f, /creatorSharePct: Number\(pol\.creatorSharePct \?\? 0\)/);
  assert.match(f, /adPoolCpmUsd: Number\(pol\.adPoolCpmUsd \?\? legacy\.videoRpmUsd \?\? 0\)/);
  assert.doesNotMatch(f, /\?\? 55\)|\?\? 1\.25\)|minPayout = policy\.minPayoutUsd \|\| 10/);
  assert.match(f, /Withdrawals are not enabled yet/);
  assert.match(f, /policy\.revenueShareEnabled && policy\.creatorSharePct > 0 && policy\.adPoolCpmUsd > 0/);
  assert.match(f, /export const onHighlightWritten/);
  for (const d of ['src/lib/monetizationRules.ts']) {
    assert.ok(fs.readFileSync(d).equals(fs.readFileSync('functions/src/monetizationRules.ts')), 'functions copy drifted');
  }
});

test('rules deployment workflow is manual-only and requires typed confirmation (never auto-publishes on push)', () => {
  const w = fs.readFileSync('.github/workflows/deploy-firebase-rules.yml', 'utf8');
  assert.doesNotMatch(w, /^\s*push:/m);
  assert.match(w, /workflow_dispatch:/);
  assert.match(w, /\$CONFIRM" != "DEPLOY"/);
});
test('no rule grants anonymous/any-user WRITE with a bare `if true`', () => {
  const bad = code.split('\n').filter((l) => /allow\s+(create|update|delete|write)[^:]*:\s*if\s+true\s*;/.test(l));
  assert.deepEqual(bad, []);
});

test('one-command deploy script targets movilover/Bana, verifies the zip, runs pre-flight and checks both live pages', () => {
  const d = fs.readFileSync('deploy-all-termux.sh', 'utf8');
  for (const n of ['OWNER="${BANA_GH_USER:-movilover}"', 'REPO="${BANA_REPO:-Bana}"', 'unzip -tq', 'BANA_FINAL_AUDIT_REPORT.md', 'npm run test:verification', 'bana-oneshot-deploy.sh', '"$BASE/admin/"', 'BANA_DRY_RUN']) assert.ok(d.includes(n), n);
  assert.doesNotMatch(d, /--force|push -f|ghp_|github_pat_/);
});

test('deploy-all reads test results from BOTH Node reporters (TAP "# pass N" and Node 24 spec "ℹ pass N") and trusts the exit code', () => {
  const d = fs.readFileSync('deploy-all-termux.sh', 'utf8');
  assert.match(d, /TRC=\$\?/); assert.match(d, /\[ "\$TRC" -ne 0 \]/); assert.match(d, /\[\^A-Za-z0-9\]\*pass/);
  const pick = (log, k) => (log.split('\n').map((l) => l.match(new RegExp('^[^A-Za-z0-9]*' + k + ' ([0-9]+)\\s*$'))).filter(Boolean).pop() || [])[1];
  for (const log of ['# tests 173\n# pass 173\n# fail 0\n', 'ℹ tests 173\nℹ suites 0\nℹ pass 173\nℹ fail 0\nℹ cancelled 0\n']) { assert.equal(pick(log, 'pass'), '173'); assert.equal(pick(log, 'fail'), '0'); }
});
