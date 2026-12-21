// users / userPrivate privacy rules tests (needs the Firestore emulator; NOT executed where authored):
//   firebase emulators:exec --only firestore "node tests/security/userPrivacy.rules.test.mjs"
import fs from 'node:fs';
import path from 'node:path';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const ts = () => firebase.firestore.FieldValue.serverTimestamp();
const testEnv = await initializeTestEnvironment({
  projectId: 'bana-userprivacy-rules-test',
  firestore: { rules, host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080) },
});
const results = [];
async function runTest(name, fn) { try { await fn(); results.push(true); console.log(`PASS: ${name}`); } catch (e) { results.push(false); console.error(`FAIL: ${name}`, e); } }
const ctx = (uid) => testEnv.authenticatedContext(uid, { email_verified: true, email: `${uid}@t.io` }).firestore();
const user = (uid, o = {}) => ({ uid, username: `${uid}_x`, displayName: uid, isVerified: false, isCreator: false, accountStatus: 'active', followersCount: 0, followingCount: 0, createdAt: new Date(), ...o });

try {
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    await d.doc('adminRoles/mod').set({ uid: 'mod', email: 'mod@t.io', role: 'moderator', assignedBy: 's', createdAt: new Date() });
    await d.doc('adminRoles/sup').set({ uid: 'sup', email: 'sup@t.io', role: 'support_staff', assignedBy: 's', createdAt: new Date() });
    for (const u of ['alice', 'bob', 'mod', 'sup']) await d.doc(`users/${u}`).set(user(u));
    await d.doc('userPrivate/alice').set({ uid: 'alice', isMinor: true, accountRestrictionNote: 'spam warning', messagingRestricted: false, createdAt: new Date(), updatedAt: new Date() });
  });
  const alice = ctx('alice'), bob = ctx('bob'), mod = ctx('mod'), sup = ctx('sup'), carol = ctx('carol');
  const anon = testEnv.unauthenticatedContext().firestore();

  await runTest('public profile discovery still works (guests and signed-in users can read users)', async () => {
    await assertSucceeds(anon.doc('users/alice').get());
    await assertSucceeds(bob.doc('users/alice').get());
  });

  await runTest('userPrivate: owner and admins read; other users and guests cannot; no unfiltered list for non-admins', async () => {
    await assertSucceeds(alice.doc('userPrivate/alice').get());
    await assertSucceeds(mod.doc('userPrivate/alice').get());
    await assertFails(bob.doc('userPrivate/alice').get());
    await assertFails(anon.doc('userPrivate/alice').get());
    await assertFails(bob.collection('userPrivate').get());
    await assertSucceeds(mod.collection('userPrivate').get());
  });

  await runTest('userPrivate create: owner once with only {uid,isMinor,createdAt,updatedAt}; no spoofing, no restriction fields', async () => {
    await assertFails(bob.doc('userPrivate/carol').set({ uid: 'carol', isMinor: false, createdAt: ts(), updatedAt: ts() })); // someone else's
    await assertFails(carol.doc('userPrivate/carol').set({ uid: 'carol', isMinor: false, messagingRestricted: false, createdAt: ts(), updatedAt: ts() })); // extra field
    await assertFails(carol.doc('userPrivate/carol').set({ uid: 'carol', isMinor: 'no', createdAt: ts(), updatedAt: ts() }));
    await assertSucceeds(carol.doc('userPrivate/carol').set({ uid: 'carol', isMinor: false, createdAt: ts(), updatedAt: ts() }));
  });

  await runTest('userPrivate update: the owner can NOT edit (no clearing a restriction / flipping isMinor); moderators can change only restriction fields', async () => {
    await assertFails(alice.doc('userPrivate/alice').update({ accountRestrictionNote: '', updatedAt: ts() }));
    await assertFails(alice.doc('userPrivate/alice').update({ isMinor: false, updatedAt: ts() }));
    await assertFails(alice.doc('userPrivate/alice').update({ messagingRestricted: false, updatedAt: ts() }));
    await assertSucceeds(mod.doc('userPrivate/alice').update({ messagingRestricted: true, accountRestrictionNote: 'review', updatedAt: ts() }));
    await assertFails(mod.doc('userPrivate/alice').update({ isMinor: false, updatedAt: ts() }));
    await assertFails(sup.doc('userPrivate/alice').update({ messagingRestricted: false, updatedAt: ts() })); // support staff: not a standing role
    await assertFails(bob.doc('userPrivate/alice').update({ messagingRestricted: false, updatedAt: ts() }));
  });

  await runTest('public users doc: cannot be created with private fields; staff can set accountStatus but not the private fields there', async () => {
    await assertFails(ctx('dave').doc('users/dave').set(user('dave', { createdAt: ts(), isMinor: false })));
    await assertFails(ctx('dave').doc('users/dave').set(user('dave', { createdAt: ts(), accountRestrictionNote: 'x' })));
    await assertSucceeds(ctx('dave').doc('users/dave').set(user('dave', { createdAt: ts() })));
    await assertSucceeds(mod.doc('users/bob').update({ accountStatus: 'suspended', updatedAt: ts() }));
    await assertFails(mod.doc('users/bob').update({ accountRestrictionNote: 'public leak', updatedAt: ts() }));
    await assertFails(mod.doc('users/bob').update({ messagingRestricted: true, updatedAt: ts() }));
    await assertFails(bob.doc('users/bob').update({ accountStatus: 'active', updatedAt: ts() })); // cannot lift own suspension
  });

  await runTest('feedHides: owner-only per-document hides; deterministic id; kind enum; cannot hide yourself; undo allowed; no unfiltered scans', async () => {
    const h = (uid, kind, target, o = {}) => ({ uid, kind, targetId: target, createdAt: ts(), ...o });
    await assertSucceeds(alice.doc('feedHides/alice_creator_bob').set(h('alice', 'creator', 'bob')));
    await assertSucceeds(alice.doc('feedHides/alice_post_p42').set(h('alice', 'post', 'p42')));
    await assertFails(alice.doc('feedHides/alice_creator_bob').set(h('alice', 'creator', 'bob')));                // update denied (no edits / duplicates)
    await assertFails(alice.doc('feedHides/alice_creator_alice').set(h('alice', 'creator', 'alice')));            // cannot hide yourself
    await assertFails(alice.doc('feedHides/alice_weird_x1').set(h('alice', 'weird', 'x1')));
    await assertFails(alice.doc('feedHides/wrong_id').set(h('alice', 'post', 'p43')));
    await assertFails(alice.doc('feedHides/bob_post_p1').set(h('bob', 'post', 'p1')));                            // spoofed owner
    await assertFails(alice.doc('feedHides/alice_post_p44').set(h('alice', 'post', 'p44', { extra: 1 })));
    await assertSucceeds(alice.collection('feedHides').where('uid', '==', 'alice').get());
    await assertFails(alice.collection('feedHides').where('uid', '==', 'bob').get());
    await assertFails(alice.collection('feedHides').get());
    await assertFails(bob.doc('feedHides/alice_post_p42').get());
    await assertFails(bob.doc('feedHides/alice_post_p42').delete());
    await assertSucceeds(alice.doc('feedHides/alice_post_p42').delete());                                          // undo
  });

  await runTest('role escalation: ordinary users cannot create adminRoles or the bootstrap kill-switch', async () => {
    await assertFails(bob.doc('adminRoles/bob').set({ uid: 'bob', email: 'bob@t.io', role: 'super_admin', assignedBy: 'bob', createdAt: ts() }));
    await assertFails(bob.doc('adminBootstrap/state').set({ disabled: true }));
    await assertFails(mod.doc('adminRoles/mod').update({ role: 'super_admin' }));
  });
} finally {
  await testEnv.cleanup();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
