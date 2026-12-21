// node --experimental-strip-types --test tests/verification/creator-ledger.logic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createDefaultRevenueSources, isSourceActive, splitRevenue, toMinor, fromMinor, deriveWallet, dedupeEntries,
  validateNewEarning, canTransition, validatePayoutRequest, entriesForPayoutEvent, reconcile,
} from '../../src/lib/creatorLedger.ts';

const activeCfg = () => {
  const c = createDefaultRevenueSources();
  c.platform_program = { enabled: true, creatorSharePct: 60, currency: 'USD', fundingConfirmed: true };
  return c;
};
const E = (id, type, amountMinor, status = 'confirmed', extra = {}) => ({ id, uid: 'u', type, amountMinor, status, idempotencyKey: id, ...extra });

test('every revenue source is disabled by default; no share, currency or funding is invented', () => {
  const c = createDefaultRevenueSources();
  for (const [k, v] of Object.entries(c)) {
    assert.deepEqual(v, { enabled: false, creatorSharePct: null, currency: null, fundingConfirmed: false }, k);
    assert.equal(isSourceActive(c, k), false);
    assert.equal(splitRevenue(c, k, 10000), null);
  }
});

test('a source is active only when enabled + percentage + currency + funding are all set', () => {
  const base = { enabled: true, creatorSharePct: 50, currency: 'USD', fundingConfirmed: true };
  const mk = (o) => ({ ...createDefaultRevenueSources(), tips: { ...base, ...o } });
  assert.equal(isSourceActive(mk({}), 'tips'), true);
  for (const bad of [{ enabled: false }, { creatorSharePct: null }, { creatorSharePct: 0 }, { creatorSharePct: 101 }, { creatorSharePct: NaN }, { currency: null }, { currency: 'U' }, { fundingConfirmed: false }]) {
    assert.equal(isSourceActive(mk(bad), 'tips'), false, JSON.stringify(bad));
  }
});

test('splitRevenue uses integer math; remainder stays with the platform; sums to gross', () => {
  const c = activeCfg();
  assert.deepEqual(splitRevenue(c, 'platform_program', 10000), { creatorMinor: 6000, platformMinor: 4000 });
  const odd = splitRevenue(c, 'platform_program', 1);
  assert.equal(odd.creatorMinor + odd.platformMinor, 1); assert.equal(odd.creatorMinor, 0);
  for (let g = 0; g < 500; g++) { const s = splitRevenue(c, 'platform_program', g); assert.equal(s.creatorMinor + s.platformMinor, g); assert.ok(Number.isInteger(s.creatorMinor)); }
  assert.equal(splitRevenue(c, 'platform_program', -5), null); assert.equal(splitRevenue(c, 'platform_program', 1.5), null);
  c.platform_program.creatorSharePct = 12.5; assert.equal(splitRevenue(c, 'platform_program', 1000).creatorMinor, 125);
});

test('toMinor/fromMinor avoid float drift and reject sub-cent values', () => {
  assert.equal(toMinor(0.1 + 0.2), 30); assert.equal(toMinor(19.99), 1999); assert.equal(toMinor(1.005), null); assert.equal(toMinor(NaN), null);
  assert.equal(fromMinor(1999), 19.99);
});

test('earnings: need an ACTIVE source; adjustments need a reason; no zero/non-integer amounts', () => {
  const off = createDefaultRevenueSources();
  assert.match(validateNewEarning(off, { type: 'earning', sourceKey: 'tips', amountMinor: 100 }).join(), /not active/);
  assert.deepEqual(validateNewEarning(activeCfg(), { type: 'earning', sourceKey: 'platform_program', amountMinor: 100 }), []);
  assert.ok(validateNewEarning(activeCfg(), { type: 'earning', amountMinor: 100 }).length);
  assert.ok(validateNewEarning(activeCfg(), { type: 'earning', sourceKey: 'platform_program', amountMinor: 0 }).length);
  assert.ok(validateNewEarning(activeCfg(), { type: 'earning', sourceKey: 'platform_program', amountMinor: 1.5 }).length);
  assert.match(validateNewEarning(off, { type: 'adjustment', amountMinor: -50, reason: 'x' }).join(), /reason/);
  assert.deepEqual(validateNewEarning(off, { type: 'adjustment', amountMinor: -50, reason: 'chargeback fix' }), []);
});

test('wallet derives from entries: estimated/pending never withdrawable; voided ignored', () => {
  const w = deriveWallet([E('a', 'earning', 5000), E('b', 'earning', 700, 'estimated'), E('c', 'earning', 300, 'pending'), E('d', 'earning', 9999, 'voided')]);
  assert.deepEqual(w, { estimatedMinor: 700, pendingMinor: 300, confirmedMinor: 5000, reservedMinor: 0, paidMinor: 0, availableMinor: 5000 });
});

test('idempotency: replaying the same key never double-credits', () => {
  const dup = [E('k1', 'earning', 1000), { ...E('k1', 'earning', 1000), id: 'other' }, E('k2', 'earning', 500)];
  assert.equal(dedupeEntries(dup).duplicates, 1);
  assert.equal(deriveWallet(dup).confirmedMinor, 1500);
  assert.equal(deriveWallet([...dup, ...dup]).confirmedMinor, 1500);
});

test('negative adjustments reduce balance and available never goes below zero', () => {
  const w = deriveWallet([E('a', 'earning', 1000), E('b', 'adjustment', -1500)]);
  assert.equal(w.confirmedMinor, -500); assert.equal(w.availableMinor, 0);
});

test('payout lifecycle: reserve -> paid keeps the books balanced; reject/cancel releases', () => {
  const base = [E('e1', 'earning', 10000)];
  const req = entriesForPayoutEvent({ uid: 'u', payoutId: 'p1', amountMinor: 4000, from: null, to: 'requested' });
  let w = deriveWallet([...base, ...req]);
  assert.equal(w.reservedMinor, 4000); assert.equal(w.availableMinor, 6000);
  const paid = entriesForPayoutEvent({ uid: 'u', payoutId: 'p1', amountMinor: 4000, from: 'processing', to: 'paid' });
  w = deriveWallet([...base, ...req, ...paid]);
  assert.deepEqual([w.reservedMinor, w.paidMinor, w.availableMinor], [0, 4000, 6000]);
  const rel = entriesForPayoutEvent({ uid: 'u', payoutId: 'p2', amountMinor: 1000, from: 'requested', to: 'rejected' });
  const req2 = entriesForPayoutEvent({ uid: 'u', payoutId: 'p2', amountMinor: 1000, from: null, to: 'requested' });
  w = deriveWallet([...base, ...req2, ...rel]); assert.equal(w.availableMinor, 10000);
  assert.deepEqual(entriesForPayoutEvent({ uid: 'u', payoutId: 'p3', amountMinor: 1, from: 'requested', to: 'approved' }), []);
  // replaying the event adds nothing
  assert.equal(deriveWallet([...base, ...req, ...req, ...paid, ...paid]).paidMinor, 4000);
});

test('payout validation: blocks unconfigured minimum/methods, over-balance, below-minimum, no profile, open request', () => {
  const wallet = deriveWallet([E('e', 'earning', 5000)]);
  const ok = { wallet, amountMinor: 2000, minPayoutMinor: 1000, method: 'bank', enabledMethods: ['bank'], hasVerifiedPayoutProfile: true, openRequestCount: 0 };
  assert.deepEqual(validatePayoutRequest(ok), []);
  assert.match(validatePayoutRequest({ ...ok, minPayoutMinor: 0 }).join(), /not configured/);
  assert.match(validatePayoutRequest({ ...ok, enabledMethods: [] }).join(), /No payout method/);
  assert.match(validatePayoutRequest({ ...ok, method: 'cash' }).join(), /not enabled/);
  assert.match(validatePayoutRequest({ ...ok, amountMinor: 5001 }).join(), /available balance/);
  assert.match(validatePayoutRequest({ ...ok, amountMinor: 999 }).join(), /minimum/);
  assert.match(validatePayoutRequest({ ...ok, amountMinor: -1 }).join(), /valid amount/);
  assert.match(validatePayoutRequest({ ...ok, amountMinor: 10.5 }).join(), /valid amount/);
  assert.match(validatePayoutRequest({ ...ok, hasVerifiedPayoutProfile: false }).join(), /payout profile/);
  assert.match(validatePayoutRequest({ ...ok, openRequestCount: 1 }).join(), /open withdrawal/);
});

test('double-spend: two requests cannot together exceed the balance (second sees reserved funds)', () => {
  const base = [E('e', 'earning', 5000)];
  const r1 = entriesForPayoutEvent({ uid: 'u', payoutId: 'a', amountMinor: 4000, from: null, to: 'requested' });
  const w = deriveWallet([...base, ...r1]);
  const errs = validatePayoutRequest({ wallet: w, amountMinor: 4000, minPayoutMinor: 100, method: 'm', enabledMethods: ['m'], hasVerifiedPayoutProfile: true, openRequestCount: 0 });
  assert.match(errs.join(), /available balance/);
});

test('payout state machine allows only legal transitions; terminal states are final', () => {
  assert.ok(canTransition('requested', 'approved')); assert.ok(canTransition('approved', 'processing')); assert.ok(canTransition('processing', 'paid'));
  assert.ok(canTransition('processing', 'failed')); assert.ok(canTransition('failed', 'processing'));
  for (const bad of [['requested', 'paid'], ['paid', 'requested'], ['paid', 'rejected'], ['rejected', 'approved'], ['cancelled', 'processing'], ['approved', 'paid'], ['processing', 'rejected']]) assert.equal(canTransition(...bad), false, bad.join('>'));
});

test('reconcile flags impossible ledgers and passes consistent ones', () => {
  const good = [E('e', 'earning', 10000), ...entriesForPayoutEvent({ uid: 'u', payoutId: 'p', amountMinor: 3000, from: null, to: 'requested' }), ...entriesForPayoutEvent({ uid: 'u', payoutId: 'p', amountMinor: 3000, from: 'processing', to: 'paid' })];
  assert.equal(reconcile(good, 'u').ok, true);
  const bad = [E('e', 'earning', 1000), E('pp', 'payout_paid', 5000)];
  assert.equal(reconcile(bad, 'u').ok, false);
  const over = [E('e', 'earning', 1000), E('r', 'payout_reserve', 5000)];
  assert.match(reconcile(over, 'u').problems.join(), /Reserved more/);
});

test('large ledger derivation is exact and fast', () => {
  const entries = Array.from({ length: 50000 }, (_, i) => E('k' + i, 'earning', 3));
  const t = Date.now();
  assert.equal(deriveWallet(entries).confirmedMinor, 150000);
  assert.ok(Date.now() - t < 2000);
});

test('static guard: no browser code writes to money collections', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => x.isDirectory() ? walk(d + '/' + x.name) : [d + '/' + x.name]);
  const files = [...walk('src'), ...walk('admin/src')].filter((f) => /\.(ts|tsx)$/.test(f));
  const writers = [];
  for (const f of files) {
    const t = fs.readFileSync(f, 'utf8');
    for (const col of ['creatorEarnings', 'financialTransactions', 'earningEvents', 'payoutRequests', 'creatorWallets']) {
      const re = new RegExp(`(addDoc|setDoc|updateDoc|deleteDoc)\\(\\s*(collection\\(|doc\\()\\s*db\\s*,\\s*'${col}'`);
      if (re.test(t)) writers.push(f + ':' + col);
    }
    if (/walletBalanceUsd:\s*increment\(/.test(t)) writers.push(f + ':advertiser wallet increment');
  }
  assert.deepEqual(writers, []);
});
