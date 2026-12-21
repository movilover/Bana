// Friend Suggestions — Firestore rules tests (requires the emulator; NOT executed where it was authored — run before release):
//   firebase emulators:exec --only firestore "node tests/security/friendSuggestions.rules.test.mjs"
import fs from 'node:fs';
import path from 'node:path';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const ts = () => firebase.firestore.FieldValue.serverTimestamp();
const inc = (n) => firebase.firestore.FieldValue.increment(n);
const testEnv = await initializeTestEnvironment({
  projectId: 'bana-friendsug-rules-test',
  firestore: { rules, host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080) },
});
const results = [];
async function runTest(name, fn) { try { await fn(); results.push(true); console.log(`PASS: ${name}`); } catch (e) { results.push(false); console.error(`FAIL: ${name}`, e); } }
const ctx = (uid) => testEnv.authenticatedContext(uid, { email_verified: true, email: `${uid}@t.io` }).firestore();
const user = (uid, o = {}) => ({ uid, username: `${uid}_x`, displayName: uid, isVerified: false, isCreator: false, accountStatus: 'active', followersCount: 0, followingCount: 0, createdAt: new Date(), ...o });
const W = { mutualFriends: 25, sharedCommunities: 15, sharedInterests: 12, sameLocation: 8, followsYou: 20, recentlyJoined: 2, verified: 4, popularity: 3 };
const S = Object.fromEntries(Object.keys(W).map((k) => [k, true]));
const cfg = (o = {}) => ({ enabled: true, feedEnabled: true, feedFirstAfter: 4, feedEveryN: 10, cardsPerSlot: 6, maxSlots: 3, cacheTtlMinutes: 15, maxFriendsSampled: 8, maxCandidates: 60, weights: W, signals: S, updatedBy: 'adm', updatedAt: ts(), ...o });
const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');

try {
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    await d.doc('adminRoles/adm').set({ uid: 'adm', email: 'adm@t.io', role: 'admin', assignedBy: 's', createdAt: new Date() });
    await d.doc('adminRoles/mod').set({ uid: 'mod', email: 'mod@t.io', role: 'moderator', assignedBy: 's', createdAt: new Date() });
    for (const u of ['alice', 'bob', 'carol', 'adm', 'mod']) await d.doc(`users/${u}`).set(user(u));
    await d.doc('users/nobody1').set(user('nobody1', { whoCanFriendRequest: 'nobody' }));
    await d.doc('userBlocks/carol_alice').set({ blockerId: 'carol', blockedUid: 'alice', createdAt: new Date() });
  });
  const alice = ctx('alice'), bob = ctx('bob'), adm = ctx('adm'), mod = ctx('mod');
  const anon = testEnv.unauthenticatedContext().firestore();

  await runTest('config: signed-in read; only Admin/Super Admin write; out-of-range rejected', async () => {
    await assertFails(anon.doc('friendSuggestionConfig/settings').get());
    await assertSucceeds(alice.doc('friendSuggestionConfig/settings').get());
    await assertFails(alice.doc('friendSuggestionConfig/settings').set(cfg({ updatedBy: 'alice' })));
    await assertFails(mod.doc('friendSuggestionConfig/settings').set(cfg({ updatedBy: 'mod' })));
    await assertFails(adm.doc('friendSuggestionConfig/settings').set(cfg({ feedEveryN: 1 })));
    await assertFails(adm.doc('friendSuggestionConfig/settings').set(cfg({ weights: { ...W, mutualFriends: 1000 } })));
    await assertSucceeds(adm.doc('friendSuggestionConfig/settings').set(cfg()));
  });

  await runTest('stats: per-user docs only; bounded increments; absolute caps; nobody can touch another user\'s doc; only admins read', async () => {
    const mine = (uid, o = {}) => ({ uid, day, updatedAt: ts(), ...o });
    await assertSucceeds(alice.doc(`friendSuggestionStats/${day}_alice`).set(mine('alice', { impressions: inc(6), runs: inc(1) }), { merge: true }));
    await assertSucceeds(bob.doc(`friendSuggestionStats/${day}_bob`).set(mine('bob', { impressions: inc(4) }), { merge: true }));
    await assertFails(alice.doc(`friendSuggestionStats/${day}_bob`).set(mine('bob', { impressions: inc(1) }), { merge: true })); // someone else's doc
    await assertFails(alice.doc(`friendSuggestionStats/${day}_alice`).set(mine('bob', { impressions: inc(1) }), { merge: true })); // spoofed uid
    await assertFails(alice.doc(`friendSuggestionStats/${day}`).set(mine('alice', { impressions: inc(1) }), { merge: true })); // legacy shared doc is closed
    await assertFails(alice.doc(`friendSuggestionStats/${day}_alice`).set(mine('alice', { impressions: inc(99999) }), { merge: true }));
    await assertFails(alice.doc(`friendSuggestionStats/${day}_alice`).set(mine('alice', { impressions: inc(501) }), { merge: true })); // per-write delta cap
    await assertFails(alice.doc(`friendSuggestionStats/${day}_alice`).set(mine('alice', { impressions: inc(-5) }), { merge: true }));
    await assertFails(alice.doc(`friendSuggestionStats/${day}_alice`).set(mine('alice', { somethingElse: 1 }), { merge: true }));
    await assertFails(alice.doc('friendSuggestionStats/not-a-day').set(mine('alice', { impressions: inc(1) })));
    await assertFails(alice.doc(`friendSuggestionStats/${day}_alice`).get());
    await assertFails(alice.collection('friendSuggestionStats').get());
    await assertSucceeds(adm.doc(`friendSuggestionStats/${day}_alice`).get());
    await assertSucceeds(adm.collection('friendSuggestionStats').get());
    await assertFails(adm.doc(`friendSuggestionStats/${day}_alice`).delete());
  });

  await runTest('dismissals: one doc per person, owner-only, deterministic id, undo allowed, no edits, no spoofing', async () => {
    const d = (uid, target, o = {}) => ({ uid, targetUid: target, createdAt: ts(), ...o });
    await assertSucceeds(alice.doc('suggestionDismissals/alice_bob').set(d('alice', 'bob')));
    await assertFails(alice.doc('suggestionDismissals/alice_bob').set(d('alice', 'bob')));                 // update denied (no duplicates / edits)
    await assertFails(alice.doc('suggestionDismissals/alice_zed').set(d('alice', 'bob')));                 // id must match target
    await assertFails(alice.doc('suggestionDismissals/bob_alice').set(d('bob', 'alice')));                 // spoofed owner
    await assertFails(alice.doc('suggestionDismissals/alice_alice').set(d('alice', 'alice')));             // cannot dismiss self
    await assertFails(alice.doc('suggestionDismissals/alice_carol').set(d('alice', 'carol', { extra: 1 })));
    await assertSucceeds(alice.collection('suggestionDismissals').where('uid', '==', 'alice').get());
    await assertFails(alice.collection('suggestionDismissals').where('uid', '==', 'bob').get());          // someone else's list
    await assertFails(alice.collection('suggestionDismissals').get());                                     // unfiltered scan
    await assertFails(bob.doc('suggestionDismissals/alice_bob').get());
    await assertFails(bob.doc('suggestionDismissals/alice_bob').delete());
    await assertSucceeds(alice.doc('suggestionDismissals/alice_bob').delete());                            // undo
  });

  await runTest('opt-out: a user can set suggestionsOptOut on their own profile only', async () => {
    await assertSucceeds(alice.doc('users/alice').update({ suggestionsOptOut: true, updatedAt: ts() }));
    await assertFails(bob.doc('users/alice').update({ suggestionsOptOut: false, updatedAt: ts() }));
  });

  const req = (from, to) => ({ fromUid: from, toUid: to, status: 'pending', createdAt: ts(), updatedAt: ts() });
  await runTest('friend requests (existing system) still work: create, no duplicates, no self-accept', async () => {
    await assertSucceeds(alice.doc('friendRequests/alice_bob').set(req('alice', 'bob')));
    await assertFails(alice.doc('friendRequests/alice_bob').set(req('alice', 'bob'))); // duplicate = update → denied
    await assertFails(alice.doc('friendRequests/alice_bob').update({ status: 'accepted', updatedAt: ts() })); // sender cannot accept
    await assertSucceeds(bob.doc('friendRequests/alice_bob').update({ status: 'accepted', updatedAt: ts() }));
  });
  await runTest('friend requests respect blocks and "nobody" policy', async () => {
    await assertFails(alice.doc('friendRequests/alice_carol').set(req('alice', 'carol'))); // carol blocked alice
    await assertFails(alice.doc('friendRequests/alice_nobody1').set(req('alice', 'nobody1')));
  });
  await runTest('cancellation: sender can delete their own pending request', async () => {
    await testEnv.withSecurityRulesDisabled((c) => c.firestore().doc('users/dave').set(user('dave')));
    const bobDb = ctx('bob');
    await assertSucceeds(bobDb.doc('friendRequests/bob_dave').set(req('bob', 'dave')));
    await assertSucceeds(bobDb.doc('friendRequests/bob_dave').delete());
  });
  await runTest('"who blocked me" is checkable per pair but not enumerable', async () => {
    await assertSucceeds(alice.doc('userBlocks/carol_alice').get());
    await assertFails(alice.collection('userBlocks').get());
  });
} finally {
  await testEnv.cleanup();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
