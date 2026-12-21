// Reports / video feedback / moderation rules tests (needs the Firestore emulator; NOT executed where authored):
//   firebase emulators:exec --only firestore "node tests/security/moderation.rules.test.mjs"
import fs from 'node:fs';
import path from 'node:path';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const ts = () => firebase.firestore.FieldValue.serverTimestamp();
const inc = (n) => firebase.firestore.FieldValue.increment(n);
const testEnv = await initializeTestEnvironment({
  projectId: 'bana-moderation-rules-test',
  firestore: { rules, host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080) },
});
const results = [];
async function runTest(name, fn) { try { await fn(); results.push(true); console.log(`PASS: ${name}`); } catch (e) { results.push(false); console.error(`FAIL: ${name}`, e); } }
const ctx = (uid) => testEnv.authenticatedContext(uid, { email_verified: true, email: `${uid}@t.io` }).firestore();
const user = (uid, o = {}) => ({ uid, username: `${uid}_x`, displayName: uid, isVerified: false, isCreator: false, accountStatus: 'active', followersCount: 0, followingCount: 0, createdAt: new Date(), ...o });
const CREATED = new Date('2026-11-01T00:00:00Z');

const reportDoc = (uid, targetType, targetId, o = {}) => ({ reporterId: uid, targetType, targetId, reason: 'Spam', details: '', status: 'pending', createdAt: ts(), ...o });
const meta = (type, id) => ({ ownerId: 'creator', contentType: type, contentId: id, contentCreatedAt: CREATED });

try {
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    await d.doc('adminRoles/mod').set({ uid: 'mod', email: 'mod@t.io', role: 'moderator', assignedBy: 's', createdAt: new Date() });
    for (const u of ['creator', 'alice', 'bob', 'carol', 'mod']) await d.doc(`users/${u}`).set(user(u));
    await d.doc('reels/reelM').set({ authorId: 'creator', status: 'active', visibility: 'public', videoUrl: 'https://x.example/v.mp4', createdAt: CREATED });
    await d.doc('posts/postV').set({ authorId: 'creator', type: 'video', status: 'active', visibility: 'public', createdAt: CREATED });
  });
  const alice = ctx('alice'), bob = ctx('bob'), carol = ctx('carol'), mod = ctx('mod');

  await runTest('reports: id must be <targetType>_<targetId>_<reporterUid> (random ids are rejected)', async () => {
    await assertFails(alice.doc('reports/random123').set(reportDoc('alice', 'post', 'p1')));
    await assertFails(alice.doc('reports/post_p1_bob').set(reportDoc('alice', 'post', 'p1')));           // someone else's slot
    await assertFails(alice.doc('reports/post_p1_alice').set(reportDoc('bob', 'post', 'p1')));            // spoofed reporterId
    await assertSucceeds(alice.doc('reports/post_p1_alice').set(reportDoc('alice', 'post', 'p1')));
  });

  await runTest('reports: duplicate by the same reporter is denied (a second set is an update; reporters cannot update)', async () => {
    await assertFails(alice.doc('reports/post_p1_alice').set(reportDoc('alice', 'post', 'p1')));
    await assertFails(alice.doc('reports/post_p1_alice').update({ details: 'edited' }));
  });

  await runTest('reports: staff can resolve but cannot rewrite reporter/target/reason/date; reporters read only their own', async () => {
    await assertSucceeds(mod.doc('reports/post_p1_alice').update({ status: 'resolved', resolutionNote: 'ok', updatedAt: ts() }));
    await assertFails(mod.doc('reports/post_p1_alice').update({ reporterId: 'bob', updatedAt: ts() }));
    await assertFails(mod.doc('reports/post_p1_alice').update({ reason: 'changed', updatedAt: ts() }));
    await assertFails(mod.doc('reports/post_p1_alice').update({ createdAt: ts() }));
    await assertSucceeds(alice.doc('reports/post_p1_alice').get());
    await assertFails(bob.doc('reports/post_p1_alice').get());
    await assertFails(alice.doc('reports/post_p1_alice').update({ status: 'dismissed' }));                // reporters cannot self-resolve
  });

  await runTest('video report: feedback + counter only commit together with the real report doc; alone is denied', async () => {
    const alone = bob.batch();
    alone.set(bob.doc('videoFeedback/reelM_bob_report'), { reelId: 'reelM', viewerId: 'bob', kind: 'report', createdAt: ts() });
    alone.set(bob.doc('videoStats/reelM'), { ...meta('reel', 'reelM'), reports: inc(1), updatedAt: ts() }, { merge: true });
    await assertFails(alone.commit());
    const ok = bob.batch();
    ok.set(bob.doc('reports/reel_reelM_bob'), reportDoc('bob', 'reel', 'reelM'));
    ok.set(bob.doc('videoFeedback/reelM_bob_report'), { reelId: 'reelM', viewerId: 'bob', kind: 'report', createdAt: ts() });
    ok.set(bob.doc('videoStats/reelM'), { ...meta('reel', 'reelM'), reports: inc(1), updatedAt: ts() }, { merge: true });
    await assertSucceeds(ok.commit());
  });

  await runTest('video report (video POST key): works with the post_<id> report path', async () => {
    const ok = bob.batch();
    ok.set(bob.doc('reports/post_postV_bob'), reportDoc('bob', 'post', 'postV'));
    ok.set(bob.doc('videoFeedback/post_postV_bob_report'), { reelId: 'post_postV', viewerId: 'bob', kind: 'report', createdAt: ts() });
    ok.set(bob.doc('videoStats/post_postV'), { ...meta('post', 'postV'), reports: inc(1), updatedAt: ts() }, { merge: true });
    await assertSucceeds(ok.commit());
  });

  await runTest('video report: a second report by the same user cannot double-count (whole batch fails)', async () => {
    const dup = bob.batch();
    dup.set(bob.doc('reports/reel_reelM_bob'), reportDoc('bob', 'reel', 'reelM'));
    dup.set(bob.doc('videoFeedback/reelM_bob_report'), { reelId: 'reelM', viewerId: 'bob', kind: 'report', createdAt: ts() });
    dup.set(bob.doc('videoStats/reelM'), { ...meta('reel', 'reelM'), reports: inc(1), updatedAt: ts() }, { merge: true });
    await assertFails(dup.commit());
  });

  await runTest('video feedback: hide and hide_creator are saved (own viewerId only); not_interested/hide still bump counters', async () => {
    const ni = alice.batch();
    ni.set(alice.doc('videoFeedback/post_postV_alice_not_interested'), { reelId: 'post_postV', viewerId: 'alice', kind: 'not_interested', createdAt: ts() });
    ni.set(alice.doc('videoStats/post_postV'), { ...meta('post', 'postV'), notInterested: inc(1), updatedAt: ts() }, { merge: true });
    ni.set(alice.doc('videoStatsPublic/post_postV'), { ...meta('post', 'postV'), notInterested: inc(1), updatedAt: ts() }, { merge: true });
    await assertSucceeds(ni.commit());
    const hd = alice.batch();
    hd.set(alice.doc('videoFeedback/post_postV_alice_hide'), { reelId: 'post_postV', viewerId: 'alice', kind: 'hide', createdAt: ts() });
    hd.set(alice.doc('videoStats/post_postV'), { ...meta('post', 'postV'), hides: inc(1), updatedAt: ts() }, { merge: true });
    hd.set(alice.doc('videoStatsPublic/post_postV'), { ...meta('post', 'postV'), hides: inc(1), updatedAt: ts() }, { merge: true });
    await assertSucceeds(hd.commit());
    await assertSucceeds(alice.doc('videoFeedback/post_postV_alice_hide_creator').set({ reelId: 'post_postV', viewerId: 'alice', kind: 'hide_creator', createdAt: ts() }));
    await assertFails(alice.doc('videoFeedback/post_postV_bob_hide_creator').set({ reelId: 'post_postV', viewerId: 'bob', kind: 'hide_creator', createdAt: ts() })); // spoofed viewer
    await assertFails(alice.doc('videoFeedback/post_postV_alice_hide_creator').set({ reelId: 'post_postV', viewerId: 'alice', kind: 'hide_creator', createdAt: ts() })); // duplicate
    await assertFails(alice.doc('videoFeedback/post_postV_alice_weird').set({ reelId: 'post_postV', viewerId: 'alice', kind: 'weird', createdAt: ts() }));
  });

  await runTest('moderation: only moderators change distribution status; resolving a report can reconcile it (private + public together)', async () => {
    const m = { ...meta('reel', 'reelM') };
    const hold = mod.batch();
    hold.set(mod.doc('videoStats/reelM'), { ...m, distStatus: 'under_review', distReason: 'report review', distUpdatedBy: 'mod', distUpdatedAt: ts(), updatedAt: ts() }, { merge: true });
    hold.set(mod.doc('videoStatsPublic/reelM'), { ...m, distStatus: 'under_review', updatedAt: ts() }, { merge: true });
    await assertSucceeds(hold.commit());
    const release = mod.batch();
    release.set(mod.doc('videoStats/reelM'), { ...m, distStatus: 'auto', distReason: 'report dismissed', distUpdatedBy: 'mod', distUpdatedAt: ts(), updatedAt: ts() }, { merge: true });
    release.set(mod.doc('videoStatsPublic/reelM'), { ...m, distStatus: 'auto', updatedAt: ts() }, { merge: true });
    await assertSucceeds(release.commit());
    await assertFails(carol.doc('videoStats/reelM').set({ ...m, distStatus: 'stopped', updatedAt: ts() }, { merge: true }));
    await assertFails(carol.doc('videoStatsPublic/reelM').set({ ...m, distStatus: 'stopped', updatedAt: ts() }, { merge: true }));
    await assertSucceeds(mod.doc('videoDistributionLog/l1').set({ key: 'reelM', action: 'report_resolved', status: 'auto', reason: 'dismissed', actorId: 'mod', createdAt: ts() }));
    await assertFails(carol.doc('videoDistributionLog/l2').set({ key: 'reelM', action: 'x1', status: 'auto', reason: '', actorId: 'carol', createdAt: ts() }));
  });
} finally {
  await testEnv.cleanup();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
