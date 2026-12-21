// Highlights audience, eligibility rule sets, notification anti-spoofing, money-write denial, commentDislikes.
// Needs the Firestore emulator (NOT EXECUTED where authored - no emulator/network was available):
//   firebase emulators:exec --only firestore "node tests/security/round3.rules.test.mjs"
import fs from 'node:fs';
import path from 'node:path';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const ts = () => firebase.firestore.FieldValue.serverTimestamp();
const testEnv = await initializeTestEnvironment({
  projectId: 'bana-round3-rules-test',
  firestore: { rules, host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080) },
});
const results = [];
async function runTest(name, fn) { try { await fn(); results.push(true); console.log(`PASS: ${name}`); } catch (e) { results.push(false); console.error(`FAIL: ${name}`, e); } }
const ctx = (uid) => testEnv.authenticatedContext(uid, { email_verified: true, email: `${uid}@t.io` }).firestore();
const user = (uid, o = {}) => ({ uid, username: `${uid}_x`, displayName: uid, isVerified: false, isCreator: false, accountStatus: 'active', followersCount: 0, followingCount: 0, createdAt: new Date(), ...o });
const item = (id, visibility = 'public') => ({ storyId: id, mediaType: 'image', mediaUrl: `https://m.example/${id}.jpg`, visibility, addedAt: 1 });
const hl = (o = {}) => ({ ownerId: 'owner', title: 'Trips', coverStoryId: 's1', items: [item('s1')], order: 0, visibility: 'only_me', updatedAt: ts(), ...o });

try {
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    await d.doc('adminRoles/fin').set({ uid: 'fin', email: 'fin@t.io', role: 'finance_manager', createdAt: new Date() });
    await d.doc('adminRoles/boss').set({ uid: 'boss', email: 'boss@t.io', role: 'super_admin', createdAt: new Date() });
    for (const u of ['owner', 'follower', 'friend', 'stranger', 'blocked', 'fin', 'boss']) await d.doc(`users/${u}`).set(user(u));
    await d.doc('userFollows/follower_owner').set({ followerId: 'follower', followingId: 'owner', createdAt: new Date() });
    await d.doc('friendships/friend_owner').set({ userA: 'friend', userB: 'owner', createdAt: new Date() });
    await d.doc('userBlocks/owner_blocked').set({ blockerId: 'owner', blockedId: 'blocked', createdAt: new Date() });
    // server-computed audiences (written by onHighlightWritten via Admin SDK)
    await d.doc('storyHighlights/pub').set(hl({ visibility: 'public' }));
    await d.doc('storyHighlights/fol').set(hl({ visibility: 'followers' }));
    await d.doc('storyHighlights/frd').set(hl({ visibility: 'friends' }));
    await d.doc('storyHighlights/own').set(hl({ visibility: 'only_me' }));
    await d.doc('monetizationRuleSets/current').set({ enabled: false, version: 1, criteria: [], groups: [], groupsOperator: 'AND', updatedBy: 'boss', updatedAt: new Date() });
  });
  const owner = ctx('owner'), follower = ctx('follower'), friend = ctx('friend'), stranger = ctx('stranger'), blocked = ctx('blocked'), fin = ctx('fin'), boss = ctx('boss');
  const anon = testEnv.unauthenticatedContext().firestore();

  await runTest('highlights: read audiences (public / followers / friends / only_me) incl. guest, stranger, blocked', async () => {
    await assertSucceeds(anon.doc('storyHighlights/pub').get());
    await assertFails(anon.doc('storyHighlights/fol').get());
    await assertSucceeds(follower.doc('storyHighlights/fol').get());
    await assertFails(stranger.doc('storyHighlights/fol').get());
    await assertFails(follower.doc('storyHighlights/frd').get());
    await assertSucceeds(friend.doc('storyHighlights/frd').get());
    await assertSucceeds(friend.doc('storyHighlights/fol').get());            // friends may see followers-level
    await assertFails(stranger.doc('storyHighlights/own').get());
    await assertSucceeds(owner.doc('storyHighlights/own').get());
    await assertFails(blocked.doc('storyHighlights/pub').get());               // blocked by the owner
  });

  await runTest('highlights: owner CANNOT escalate the audience; only server may (writes must carry only_me)', async () => {
    await assertFails(owner.doc('storyHighlights/new1').set(hl({ visibility: 'public' })));
    await assertSucceeds(owner.doc('storyHighlights/new1').set(hl()));
    await assertFails(owner.doc('storyHighlights/pub').set(hl({ visibility: 'public', title: 'Edited' })));   // content change must reset
    await assertSucceeds(owner.doc('storyHighlights/pub').set(hl({ title: 'Edited' })));
    await assertSucceeds(owner.doc('storyHighlights/fol').update({ order: 3, updatedAt: ts() }));               // reorder keeps audience
    await assertFails(owner.doc('storyHighlights/fol').update({ visibility: 'public', updatedAt: ts() }));
  });

  await runTest('highlights: wrong owner / unauthenticated / forged ownerId / extra fields / too many items denied', async () => {
    await assertFails(stranger.doc('storyHighlights/x1').set(hl()));
    await assertFails(anon.doc('storyHighlights/x2').set(hl()));
    await assertFails(owner.doc('storyHighlights/x3').set(hl({ ownerId: 'stranger' })));
    await assertFails(owner.doc('storyHighlights/x4').set(hl({ isAdmin: true })));
    await assertFails(owner.doc('storyHighlights/x5').set(hl({ items: Array.from({ length: 101 }, (_, i) => item('s' + i)) })));
    await assertFails(stranger.doc('storyHighlights/own').delete());
    await assertSucceeds(owner.doc('storyHighlights/x6').set(hl()));
    await assertSucceeds(owner.doc('storyHighlights/x6').delete());
  });

  await runTest('rule sets: only super/finance admins publish, version must increase by exactly one, history is immutable', async () => {
    const next = (v) => ({ enabled: true, version: v, criteria: [], groups: [], groupsOperator: 'AND', updatedBy: 'fin', updatedAt: ts() });
    await assertFails(stranger.doc('monetizationRuleSets/current').set({ ...next(2), updatedBy: 'stranger' }));
    await assertFails(anon.doc('monetizationRuleSets/current').get());
    await assertSucceeds(stranger.doc('monetizationRuleSets/current').get());
    await assertFails(fin.doc('monetizationRuleSets/current').set(next(5)));       // skipped versions
    await assertFails(fin.doc('monetizationRuleSets/current').set({ ...next(2), enabled: 'yes' }));
    await assertSucceeds(fin.doc('monetizationRuleSets/current').set(next(2)));
    await assertFails(fin.doc('monetizationRuleSets/current').delete());
    const h = { version: 2, changedBy: 'fin', reason: 'raise threshold', createdAt: ts(), before: null, after: {} };
    await assertFails(stranger.doc('monetizationRuleSetHistory/v2').set({ ...h, changedBy: 'stranger' }));
    await assertFails(fin.doc('monetizationRuleSetHistory/v9').set(h));            // id must match version
    await assertSucceeds(fin.doc('monetizationRuleSetHistory/v2').set(h));
    await assertFails(fin.doc('monetizationRuleSetHistory/v2').update({ reason: 'tampered' }));
    await assertFails(boss.doc('monetizationRuleSetHistory/v2').delete());
    await assertFails(stranger.doc('monetizationRuleSetHistory/v2').get());
  });

  await runTest('client money writes are denied (balances, earnings, payouts, ledger, server-only snapshots)', async () => {
    await assertFails(owner.doc('creatorEarnings/e1').set({ uid: 'owner', amountUsd: 999, createdAt: ts() }));
    await assertFails(owner.doc('payoutRequests/p1').set({ uid: 'owner', amountUsd: 50, status: 'approved', createdAt: ts() }));
    await assertFails(owner.doc('financialTransactions/t1').set({ uid: 'owner', amountUsd: 50, createdAt: ts() }));
    await assertFails(owner.doc('eligibilitySnapshots/s1').set({ uid: 'owner', status: 'eligible' }));
    await assertFails(owner.doc('creatorEligibility/owner').set({ uid: 'owner', eligibleToApply: true }));
  });

  await runTest('notifications: cannot forge actor, type, off-site link, oversized text, or notify across a block', async () => {
    const n = (o = {}) => ({ recipientId: 'stranger', actorId: 'owner', actorName: 'Owner', type: 'like', title: 'Liked', body: 'x', linkUrl: '/post/1', dedupeKey: 'k', isRead: false, createdAt: ts(), ...o });
    await assertSucceeds(owner.collection('notifications').add(n()));
    await assertFails(owner.collection('notifications').add(n({ actorId: 'boss' })));                   // forged actor
    await assertFails(owner.collection('notifications').add(n({ type: 'admin_alert' })));               // unknown kind
    await assertFails(owner.collection('notifications').add(n({ linkUrl: 'https://evil.example/x' })));  // off-site link
    await assertFails(owner.collection('notifications').add(n({ linkUrl: '//evil.example' })));
    await assertFails(owner.collection('notifications').add(n({ body: 'x'.repeat(501) })));
    await assertFails(owner.collection('notifications').add(n({ recipientId: 'blocked' })));            // owner blocked this user
    await assertFails(owner.collection('notifications').add(n({ isRead: true })));
    await assertFails(anon.collection('notifications').add(n()));
  });

  await runTest('commentDislikes: deterministic id, own userId only, own delete only', async () => {
    const d = (o = {}) => ({ commentId: 'c1', targetId: 'r1', targetType: 'reel', userId: 'owner', createdAt: ts(), ...o });
    await assertSucceeds(owner.doc('commentDislikes/c1_owner').set(d()));
    await assertFails(stranger.doc('commentDislikes/c1_stranger').set(d()));                           // userId spoof
    await assertFails(stranger.doc('commentDislikes/random').set(d({ userId: 'stranger' })));          // non-deterministic id
    await assertFails(stranger.doc('commentDislikes/c1_owner').delete());
    await assertSucceeds(owner.doc('commentDislikes/c1_owner').delete());
  });
} finally {
  await testEnv.cleanup();
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} round3 rules tests passed`);
  if (failed) process.exit(1);
}
