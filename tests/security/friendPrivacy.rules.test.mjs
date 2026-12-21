// Friendships / friend-list privacy rules tests (needs the Firestore emulator; NOT executed where authored):
//   firebase emulators:exec --only firestore "node tests/security/friendPrivacy.rules.test.mjs"
import fs from 'node:fs';
import path from 'node:path';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const ts = () => firebase.firestore.FieldValue.serverTimestamp();
const testEnv = await initializeTestEnvironment({
  projectId: 'bana-friendprivacy-rules-test',
  firestore: { rules, host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080) },
});
const results = [];
async function runTest(name, fn) { try { await fn(); results.push(true); console.log(`PASS: ${name}`); } catch (e) { results.push(false); console.error(`FAIL: ${name}`, e); } }
const ctx = (uid) => testEnv.authenticatedContext(uid, { email_verified: true, email: `${uid}@t.io` }).firestore();
const user = (uid, o = {}) => ({ uid, username: `${uid}_x`, displayName: uid, isVerified: false, isCreator: false, accountStatus: 'active', followersCount: 0, followingCount: 0, createdAt: new Date(), ...o });
const link = (owner, friend) => ({ ownerUid: owner, friendUid: friend, createdAt: new Date() });
const pair = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);

try {
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    await d.doc('adminRoles/adm').set({ uid: 'adm', email: 'adm@t.io', role: 'admin', assignedBy: 's', createdAt: new Date() });
    // pub: public list; fr: friends-only list; priv: private account; hid: only_me; viewer/friend/stranger/blocked actors
    const U = {
      pub: {}, fr: { whoCanViewFriends: 'friends' }, priv: { isPrivateAccount: true }, hid: { whoCanViewFriends: 'only_me' },
      viewer: {}, stranger: {}, blocked: {}, f1: {}, f2: {}, adm: {},
    };
    for (const [u, o] of Object.entries(U)) await d.doc(`users/${u}`).set(user(u, o));
    // every owner is friends with f1 and f2; viewer is also a friend of fr and priv
    const friendships = [['pub', 'f1'], ['pub', 'f2'], ['fr', 'f1'], ['fr', 'viewer'], ['priv', 'f1'], ['priv', 'viewer'], ['hid', 'f1'], ['hid', 'viewer']];
    for (const [a, b] of friendships) {
      await d.doc(`friendships/${pair(a, b)}`).set({ participants: [a, b].sort(), createdAt: new Date() });
      await d.doc(`friendLinks/${a}_${b}`).set(link(a, b));
      await d.doc(`friendLinks/${b}_${a}`).set(link(b, a));
    }
    await d.doc('userBlocks/pub_blocked').set({ blockerId: 'pub', blockedUid: 'blocked', createdAt: new Date() });
  });
  const viewer = ctx('viewer'), stranger = ctx('stranger'), blocked = ctx('blocked'), f1 = ctx('f1'), adm = ctx('adm'), pub = ctx('pub');
  const anon = testEnv.unauthenticatedContext().firestore();
  const list = (db, owner) => db.collection('friendLinks').where('ownerUid', '==', owner).get();

  await runTest('friendships pair docs: only participants (and admins) can read; strangers cannot read or probe existence', async () => {
    await assertSucceeds(f1.doc('friendships/f1_pub').get());
    await assertSucceeds(pub.doc('friendships/f1_pub').get());
    await assertFails(stranger.doc('friendships/f1_pub').get());
    await assertFails(anon.doc('friendships/f1_pub').get());
    await assertSucceeds(stranger.doc('friendships/stranger_zzz').get()); // my own (non-existent) pair: allowed, returns empty
    await assertFails(stranger.doc('friendships/f1_zzz').get()); // someone else's non-existent pair: denied (no existence probing)
    await assertSucceeds(adm.doc('friendships/f1_pub').get());
  });

  await runTest('friendships list: only my own pairs; a query on someone else is denied', async () => {
    await assertSucceeds(f1.collection('friendships').where('participants', 'array-contains', 'f1').get());
    await assertFails(stranger.collection('friendships').where('participants', 'array-contains', 'f1').get());
    await assertFails(stranger.collection('friendships').get());
    await assertFails(anon.collection('friendships').where('participants', 'array-contains', 'f1').get());
  });

  await runTest('friendLinks: public list (everyone, non-private) is readable by any signed-in user, not by guests', async () => {
    await assertSucceeds(list(stranger, 'pub'));
    await assertFails(list(anon, 'pub'));
  });

  await runTest('friendLinks: blocked users cannot read the blocker\'s list; the list owner always can', async () => {
    await assertFails(list(blocked, 'pub'));
    await assertSucceeds(list(pub, 'pub'));
  });

  await runTest('friendLinks: whoCanViewFriends=friends -> friends only', async () => {
    await assertSucceeds(list(viewer, 'fr'));
    await assertFails(list(stranger, 'fr'));
  });

  await runTest('friendLinks: private account hides its friend list from non-friends even when set to everyone', async () => {
    await assertSucceeds(list(viewer, 'priv'));
    await assertFails(list(stranger, 'priv'));
  });

  await runTest('friendLinks: only_me hides the list from everyone but the owner (and admins)', async () => {
    await assertFails(list(viewer, 'hid'));
    await assertFails(list(stranger, 'hid'));
    await assertSucceeds(list(ctx('hid'), 'hid'));
    await assertSucceeds(list(adm, 'hid'));
  });

  await runTest('friendLinks: unconstrained collection scans are denied (rules are not filters)', async () => {
    await assertFails(stranger.collection('friendLinks').get());
    await assertFails(viewer.collection('friendLinks').limit(50).get());
  });

  await runTest('mutual-friend signal: a friend may read their friend\'s (friends-visible) list, a stranger may not', async () => {
    await assertSucceeds(list(viewer, 'fr'));   // viewer is a friend of fr -> permitted signal
    await assertFails(list(viewer, 'hid'));     // only_me -> never usable for suggestions
  });

  await runTest('friendLinks create: needs an existing friendship, being a participant, canonical id, no extra fields, no blocks', async () => {
    await assertFails(stranger.doc('friendLinks/stranger_f2').set({ ownerUid: 'stranger', friendUid: 'f2', createdAt: ts() })); // no friendship
    await assertFails(stranger.doc('friendLinks/f1_pub').set({ ownerUid: 'f1', friendUid: 'pub', createdAt: ts() })); // not a participant
    await assertFails(f1.doc('friendLinks/f1_pub').set({ ownerUid: 'f1', friendUid: 'pub', createdAt: ts(), extra: 1 }));
    await assertFails(f1.doc('friendLinks/wrongid').set({ ownerUid: 'f1', friendUid: 'pub', createdAt: ts() }));
    await assertSucceeds(f1.doc('friendLinks/f1_pub').set({ ownerUid: 'f1', friendUid: 'pub', createdAt: ts() })); // lazy backfill path
  });

  await runTest('accept is atomic: request update + friendship + both links in ONE batch succeed; links without the pair fail', async () => {
    await assertSucceeds(ctx('viewer').doc('friendRequests/viewer_stranger').set({ fromUid: 'viewer', toUid: 'stranger', status: 'pending', createdAt: ts(), updatedAt: ts() }));
    const bad = stranger.batch();
    bad.set(stranger.doc('friendLinks/stranger_viewer'), { ownerUid: 'stranger', friendUid: 'viewer', createdAt: ts() });
    await assertFails(bad.commit());
    const b = stranger.batch();
    b.update(stranger.doc('friendRequests/viewer_stranger'), { status: 'accepted', updatedAt: ts() });
    b.set(stranger.doc('friendships/stranger_viewer'), { participants: ['stranger', 'viewer'], createdAt: ts() });
    b.set(stranger.doc('friendLinks/stranger_viewer'), { ownerUid: 'stranger', friendUid: 'viewer', createdAt: ts() });
    b.set(stranger.doc('friendLinks/viewer_stranger'), { ownerUid: 'viewer', friendUid: 'stranger', createdAt: ts() });
    await assertSucceeds(b.commit());
  });

  await runTest('unfriend: either participant may delete the pair and the links; outsiders cannot', async () => {
    await assertFails(ctx('blocked').doc('friendLinks/stranger_viewer').delete());
    await assertSucceeds(stranger.doc('friendLinks/stranger_viewer').delete());
    await assertSucceeds(viewer.doc('friendLinks/viewer_stranger').delete());
    await assertSucceeds(stranger.doc('friendships/stranger_viewer').delete());
    await assertFails(ctx('blocked').doc('friendships/f1_pub').delete());
  });
} finally {
  await testEnv.cleanup();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
