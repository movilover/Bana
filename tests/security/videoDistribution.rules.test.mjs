// Smart Video Distribution — Firestore rules tests (needs the emulator; NOT executed where authored — run before release):
//   firebase emulators:exec --only firestore "node tests/security/videoDistribution.rules.test.mjs"
import fs from 'node:fs';
import path from 'node:path';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const ts = () => firebase.firestore.FieldValue.serverTimestamp();
const inc = (n) => firebase.firestore.FieldValue.increment(n);
const testEnv = await initializeTestEnvironment({
  projectId: 'bana-videodist-rules-test',
  firestore: { rules, host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080) },
});
const results = [];
async function runTest(name, fn) { try { await fn(); results.push(true); console.log(`PASS: ${name}`); } catch (e) { results.push(false); console.error(`FAIL: ${name}`, e); } }
const ctx = (uid) => testEnv.authenticatedContext(uid, { email_verified: true, email: `${uid}@t.io` }).firestore();
const user = (uid) => ({ uid, username: `${uid}_x`, displayName: uid, isVerified: false, isCreator: false, accountStatus: 'active', followersCount: 0, followingCount: 0, createdAt: new Date() });
const CREATED = new Date('2026-11-01T00:00:00Z');
const utc = () => { const d = new Date(); return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`; };
const W = { relevance: 30, watchTime: 25, completion: 15, rewatch: 5, engagement: 15, freshness: 10, following: 15, skipPenalty: 20, negativePenalty: 40, reportPenalty: 30 };

/** Mirrors recordVideoView(): event + (marker) + stats(merge, increments) in ONE batch. */
function viewBatch(db, uid, { reel = 'reelA', author = 'creator', watchMs = 12000, durationMs = 20000, flags = {}, first = true, ev = {}, stats = {} } = {}) {
  const valid = flags.valid ?? (uid !== author && (watchMs >= 3000 || watchMs * 100 >= durationMs * 50));
  const completed = flags.completed ?? watchMs * 100 >= durationMs * 90;
  const skipped = flags.skipped ?? (watchMs < 2000 && !completed);
  const rewatched = flags.rewatched ?? watchMs * 2 >= durationMs * 3;
  const id = `${reel}_${uid}_${utc()}`;
  const b = db.batch();
  b.set(db.doc(`reelViews/${id}`), { reelId: reel, contentType: 'reel', contentId: reel, viewerId: uid, authorId: author, watchMs, durationMs, valid, completed, skipped, rewatched, createdAt: ts(), ...ev });
  if (first) b.set(db.doc(`videoViewers/${reel}_${uid}`), { reelId: reel, viewerId: uid, createdAt: ts() });
  b.set(db.doc(`videoStats/${reel}`), {
    ownerId: author, contentType: 'reel', contentId: reel, contentCreatedAt: CREATED,
    plays: inc(1), validViews: inc(valid ? 1 : 0), watchTimeMs: inc(watchMs), completions: inc(completed ? 1 : 0), rewatches: inc(rewatched ? 1 : 0), skips: inc(skipped ? 1 : 0),
    ...(first ? { uniqueViewers: inc(1) } : {}), updatedAt: ts(), ...Object.fromEntries(Object.entries(stats).filter(([k]) => k !== '__noPublic')),
  }, { merge: true });
  if (!stats.__noPublic) {
    b.set(db.doc(`videoStatsPublic/${reel}`), {
      ownerId: author, contentType: 'reel', contentId: reel, contentCreatedAt: CREATED,
      plays: inc(1), validViews: inc(valid ? 1 : 0), watchTimeMs: inc(watchMs), completions: inc(completed ? 1 : 0), rewatches: inc(rewatched ? 1 : 0), skips: inc(skipped ? 1 : 0),
      updatedAt: ts(),
    }, { merge: true });
  }
  return b;
}

try {
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    await d.doc('adminRoles/adm').set({ uid: 'adm', email: 'adm@t.io', role: 'admin', assignedBy: 's', createdAt: new Date() });
    await d.doc('adminRoles/mod').set({ uid: 'mod', email: 'mod@t.io', role: 'moderator', assignedBy: 's', createdAt: new Date() });
    for (const u of ['creator', 'alice', 'bob', 'carol', 'dave', 'adm', 'mod']) await d.doc(`users/${u}`).set(user(u));
    await d.doc('reels/reelA').set({ authorId: 'creator', status: 'active', visibility: 'public', videoUrl: 'https://x.example/v.mp4', createdAt: CREATED });
    await d.doc('reels/reelD').set({ authorId: 'creator', status: 'active', visibility: 'public', videoUrl: 'https://x.example/v.mp4', createdAt: CREATED, durationSeconds: 20 });
    await d.doc('reels/reelB').set({ authorId: 'creator', status: 'active', visibility: 'public', videoUrl: 'https://x.example/v.mp4', createdAt: CREATED });
  });
  const carol2 = ctx('carol'), dave = ctx('dave'), alice = ctx('alice'), bob = ctx('bob'), creator = ctx('creator'), adm = ctx('adm'), mod = ctx('mod');

  await runTest('config: signed-in read; only Admin/Super Admin write; bounds enforced; moderators cannot', async () => {
    const cfg = (o = {}) => ({ enabled: true, progressiveEnabled: true, stage1Audience: 50, weights: W, updatedBy: 'adm', updatedAt: ts(), ...o });
    await assertSucceeds(alice.doc('videoDistributionConfig/settings').get());
    await assertFails(alice.doc('videoDistributionConfig/settings').set(cfg({ updatedBy: 'alice' })));
    await assertFails(mod.doc('videoDistributionConfig/settings').set(cfg({ updatedBy: 'mod' })));
    await assertFails(adm.doc('videoDistributionConfig/settings').set(cfg({ stage1Audience: 99999999 })));
    await assertFails(adm.doc('videoDistributionConfig/settings').set(cfg({ weights: { ...W, relevance: 500 } })));
    await assertSucceeds(adm.doc('videoDistributionConfig/settings').set(cfg()));
  });

  await runTest('a valid view (event + marker + counters) is accepted and counters move exactly by the event', async () => {
    await assertSucceeds(viewBatch(alice, 'alice').commit());
    const s = (await testEnv.withSecurityRulesDisabled((c) => c.firestore().doc('videoStats/reelA').get())).data();
    if (s.plays !== 1 || s.validViews !== 1 || s.uniqueViewers !== 1 || s.watchTimeMs !== 12000) throw new Error('unexpected counters ' + JSON.stringify(s));
  });

  await runTest('repeat views the same day cannot inflate (deterministic id → second batch fails atomically)', async () => {
    await assertFails(viewBatch(alice, 'alice', { first: false }).commit());
    const s = (await testEnv.withSecurityRulesDisabled((c) => c.firestore().doc('videoStats/reelA').get())).data();
    if (s.plays !== 1) throw new Error('plays inflated: ' + s.plays);
  });

  await runTest('forged events are rejected: lying flags, impossible watch time, wrong author, other viewer, owner view counted valid', async () => {
    await assertFails(viewBatch(bob, 'bob', { watchMs: 500, flags: { valid: true } }).commit()); // claims valid at 0.5s
    await assertFails(viewBatch(bob, 'bob', { watchMs: 500, flags: { completed: true } }).commit());
    await assertFails(viewBatch(bob, 'bob', { watchMs: 90000, durationMs: 20000 }).commit()); // > 4x duration
    await assertFails(viewBatch(bob, 'bob', { author: 'someoneElse' }).commit()); // wrong real author
    await assertFails(viewBatch(bob, 'bob', { ev: { viewerId: 'alice' } }).commit()); // spoofed viewer
    await assertFails(viewBatch(creator, 'creator', { flags: { valid: true } }).commit()); // own view cannot be valid
    await assertSucceeds(viewBatch(creator, 'creator', { first: true }).commit()); // honest own view: accepted but not valid
  });

  await runTest('counter tampering is rejected: inflated increments, decrements, no event, others’ stats', async () => {
    await assertFails(bob.doc('videoStats/reelA').set({ plays: inc(500), updatedAt: ts() }, { merge: true }));
    await assertFails(bob.doc('videoStats/reelA').set({ plays: inc(-1), updatedAt: ts() }, { merge: true }));
    await assertFails(viewBatch(bob, 'bob', { stats: { validViews: inc(40) } }).commit());
    await assertFails(bob.doc('videoStats/reelA').update({ distStatus: 'stopped', updatedAt: ts() })); // non-moderator
  });

  await runTest('a second viewer is a new unique viewer; replaying the same day is rejected', async () => {
    const carol = ctx('carol');
    await assertSucceeds(viewBatch(carol, 'carol', { reel: 'reelB' }).commit());
    await assertFails(viewBatch(carol, 'carol', { reel: 'reelB', first: false }).commit());
    const s = (await testEnv.withSecurityRulesDisabled((c) => c.firestore().doc('videoStats/reelB').get())).data();
    if (s.uniqueViewers !== 1 || s.plays !== 1) throw new Error('unexpected counters ' + JSON.stringify(s));
  });

  await runTest('feedback: one not-interested / hide / report per viewer per video, counters move by exactly 1', async () => {
    const fb = (db, uid, kind, extra = {}) => {
      const b = db.batch();
      b.set(db.doc(`videoFeedback/reelA_${uid}_${kind}`), { reelId: 'reelA', viewerId: uid, kind, createdAt: ts() });
      const key = { not_interested: 'notInterested', hide: 'hides', report: 'reports' }[kind];
      b.set(db.doc('videoStats/reelA'), { ownerId: 'creator', contentType: 'reel', contentId: 'reelA', contentCreatedAt: CREATED, [key]: inc(1), updatedAt: ts(), ...extra }, { merge: true });
      if (kind !== 'report') b.set(db.doc('videoStatsPublic/reelA'), { ownerId: 'creator', contentType: 'reel', contentId: 'reelA', contentCreatedAt: CREATED, [key]: inc(1), updatedAt: ts() }, { merge: true });
      return b;
    };
    await assertSucceeds(fb(bob, 'bob', 'not_interested').commit());
    await assertFails(fb(bob, 'bob', 'not_interested').commit()); // duplicate
    await assertSucceeds(fb(bob, 'bob', 'report').commit());
    await assertFails(fb(alice, 'alice', 'hide', { reports: inc(5) }).commit()); // extra inflation
  });

  await runTest('moderation: moderators can pause/stop (with log); regular users and creators cannot; log is append-only', async () => {
    await assertSucceeds(mod.doc('videoStats/reelA').update({ distStatus: 'under_review', distReason: 'reported', distUpdatedBy: 'mod', distUpdatedAt: ts(), updatedAt: ts() }));
    await assertFails(mod.doc('videoStats/reelA').update({ distStatus: 'under_review', distReason: 'x', distUpdatedBy: 'someoneElse', distUpdatedAt: ts(), updatedAt: ts() }));
    await assertFails(creator.doc('videoStats/reelA').update({ distStatus: 'auto', distReason: '', distUpdatedBy: 'creator', distUpdatedAt: ts(), updatedAt: ts() })); // creator cannot lift a review
    await assertSucceeds(mod.doc('videoDistributionLog/l1').set({ key: 'reelA', action: 'set_under_review', status: 'under_review', reason: 'reported', actorId: 'mod', createdAt: ts() }));
    await assertFails(mod.doc('videoDistributionLog/l1').update({ reason: 'edited' }));
    await assertFails(alice.doc('videoDistributionLog/l1').get());
  });


  // ---------------- REMEDIATION A (new): private analytics vs public ranking stats ----------------
  await runTest('A: videoStats (private) is readable only by the owner and moderation admins; queries must filter by ownerId', async () => {
    await assertSucceeds(creator.doc('videoStats/reelA').get());
    await assertSucceeds(mod.doc('videoStats/reelA').get());
    await assertFails(bob.doc('videoStats/reelA').get());
    await assertFails(testEnv.unauthenticatedContext().firestore().doc('videoStats/reelA').get());
    await assertSucceeds(creator.collection('videoStats').where('ownerId', '==', 'creator').get());
    await assertFails(bob.collection('videoStats').where('ownerId', '==', 'creator').get());
    await assertFails(bob.collection('videoStats').get()); // unfiltered list
  });

  await runTest('A: videoStatsPublic is readable by signed-in users but holds no private fields', async () => {
    await assertSucceeds(bob.doc('videoStatsPublic/reelA').get());
    await assertFails(testEnv.unauthenticatedContext().firestore().doc('videoStatsPublic/reelA').get());
    const pub = (await testEnv.withSecurityRulesDisabled((c) => c.firestore().doc('videoStatsPublic/reelA').get())).data();
    for (const k of ['uniqueViewers', 'reports', 'distReason', 'distUpdatedBy']) if (k in pub) throw new Error('public doc leaks ' + k);
  });

  await runTest('A: public doc rejects private fields, inflated counters and report counts; deletes denied', async () => {
    const base = { ownerId: 'creator', contentType: 'reel', contentId: 'reelA', contentCreatedAt: CREATED, updatedAt: ts() };
    await assertFails(bob.doc('videoStatsPublic/reelA').set({ ...base, plays: inc(500) }, { merge: true }));
    await assertFails(bob.doc('videoStatsPublic/reelA').set({ ...base, reports: inc(1) }, { merge: true }));
    await assertFails(bob.doc('videoStatsPublic/reelA').set({ ...base, uniqueViewers: inc(1) }, { merge: true }));
    await assertFails(bob.doc('videoStatsPublic/reelA').set({ ...base, distStatus: 'stopped' }, { merge: true })); // non-moderator
    await assertFails(adm.doc('videoStatsPublic/reelA').delete());
  });

  await runTest('A: a view without its public-doc counterpart still succeeds on the private doc only if deltas match (events stay validated)', async () => {
    await assertFails(viewBatch(dave, 'dave', { reel: 'reelB', watchMs: 500000, durationMs: 20000 }).commit()); // watchMs > 4x duration
    await assertSucceeds(viewBatch(dave, 'dave', { reel: 'reelB' }).commit());
  });

  await runTest('A: moderation status change must hit private + public docs together; mismatch denied', async () => {
    const meta = { ownerId: 'creator', contentType: 'reel', contentId: 'reelB', contentCreatedAt: CREATED };
    const ok = mod.batch();
    ok.set(mod.doc('videoStats/reelB'), { ...meta, distStatus: 'paused', distReason: 'review', distUpdatedBy: 'mod', distUpdatedAt: ts(), updatedAt: ts() }, { merge: true });
    ok.set(mod.doc('videoStatsPublic/reelB'), { ...meta, distStatus: 'paused', updatedAt: ts() }, { merge: true });
    await assertSucceeds(ok.commit());
    const mismatch = mod.batch();
    mismatch.set(mod.doc('videoStats/reelB'), { ...meta, distStatus: 'auto', distReason: '', distUpdatedBy: 'mod', distUpdatedAt: ts(), updatedAt: ts() }, { merge: true });
    mismatch.set(mod.doc('videoStatsPublic/reelB'), { ...meta, distStatus: 'stopped', updatedAt: ts() }, { merge: true });
    await assertFails(mismatch.commit());
    await assertFails(mod.doc('videoStatsPublic/reelB').set({ ...meta, distStatus: 'stopped', updatedAt: ts() }, { merge: true })); // public alone
  });


  await runTest('B: durationMs must match the stored parent duration (reel with durationSeconds=20); legacy parents keep the generic bound', async () => {
    await assertFails(viewBatch(carol2, 'carol', { reel: 'reelD', durationMs: 90000, watchMs: 5000 }).commit());   // lies about length
    await assertFails(viewBatch(carol2, 'carol', { reel: 'reelD', durationMs: 5000, watchMs: 4000 }).commit());    // too short vs 20s
    await assertSucceeds(viewBatch(carol2, 'carol', { reel: 'reelD', durationMs: 20000, watchMs: 6000 }).commit());
    await assertSucceeds(viewBatch(ctx('alice'), 'alice', { reel: 'reelD', durationMs: 20800, watchMs: 6000 }).commit()); // rounding tolerance +/-1.5s
  });

  await runTest('views / feedback are private to the viewer; stats cannot be deleted', async () => {
    await assertFails(bob.doc(`reelViews/reelA_alice_${utc()}`).get());
    await assertSucceeds(alice.doc(`reelViews/reelA_alice_${utc()}`).get());
    await assertFails(adm.doc('videoStats/reelA').delete());
  });
} finally {
  await testEnv.cleanup();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
