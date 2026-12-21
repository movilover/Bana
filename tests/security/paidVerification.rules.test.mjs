// Paid Profile Verification — Firestore rules tests.
// Requires the Firestore emulator:
//   firebase emulators:exec --only firestore "node tests/security/paidVerification.rules.test.mjs"
// NOTE: written against the same harness as prompt09.rules.test.mjs. It was NOT executed in the
// environment where it was authored (no network / emulator available) — run it before release.
import fs from 'node:fs';
import path from 'node:path';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const ts = () => firebase.firestore.FieldValue.serverTimestamp();
const testEnv = await initializeTestEnvironment({
  projectId: 'bana-paidverif-rules-test',
  firestore: {
    rules,
    host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1',
    port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080),
  },
});

const results = [];
async function runTest(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log(`PASS: ${name}`); }
  catch (e) { results.push({ name, ok: false }); console.error(`FAIL: ${name}`, e); }
}
const ctx = (uid, email) => testEnv.authenticatedContext(uid, { email_verified: true, email: email || `${uid}@t.io` }).firestore();
const user = (uid) => ({
  uid, username: `${uid}_x`, displayName: uid, isVerified: false, isCreator: false,
  accountStatus: 'active', followersCount: 0, followingCount: 0, createdAt: new Date(),
});
const FEE = 500; // fixture only
const config = {
  enabled: true, feeAmount: FEE, currency: 'BDT', generalInstructions: '',
  methods: {
    bkash: { enabled: true, number: '01700000000', accountType: 'personal', instructions: '' },
    nagad: { enabled: false, number: '', accountType: 'personal', instructions: '' },
    rocket: { enabled: true, number: '018000000009', accountType: 'personal', instructions: '' },
  },
  updatedBy: 'super_1', updatedAt: new Date(),
};

/** Mirrors submitPaidVerification(): application + status pointer + uniqueness lock in ONE batch. */
function submitBatch(db, uid, appId, over = {}) {
  const method = over.method || 'bkash';
  const txn = over.transactionId || 'TXN123456';
  const key = `${method}__${txn}`;
  const b = db.batch();
  b.set(db.doc(`paidVerificationApplications/${appId}`), {
    uid, username: `${uid}_x`, displayName: uid, method, transactionId: txn, transactionKey: key,
    senderNumber: '01712345678', amount: FEE, currency: 'BDT', reference: '', status: 'payment_pending',
    history: [{ status: 'payment_pending', actorUid: uid, at: new Date().toISOString() }],
    createdAt: ts(), updatedAt: ts(), ...(over.app || {}),
  });
  b.set(db.doc(`verificationStatus/${uid}`), { uid, status: 'payment_pending', applicationId: appId, updatedAt: ts(), ...(over.status || {}) });
  if (!over.skipClaim) b.set(db.doc(`paymentClaims/${key}`), { uid, applicationId: appId, method, createdAt: ts() });
  return b;
}
function approveBatch(db, adminUid, app, appId) {
  const b = db.batch();
  b.update(db.doc(`paidVerificationApplications/${appId}`), {
    status: 'verified', reviewedBy: adminUid, reviewedAt: ts(), approvedAt: ts(), adminNote: '',
    history: [...app.history, { status: 'verified', actorUid: adminUid, at: new Date().toISOString() }], updatedAt: ts(),
  });
  b.set(db.doc(`verificationStatus/${app.uid}`), { uid: app.uid, status: 'verified', applicationId: appId, updatedAt: ts() });
  b.update(db.doc(`users/${app.uid}`), { isVerified: true, verificationType: 'paid', updatedAt: ts() });
  if (!(app.noAudit)) addAudit(b, db, adminUid, appId, 'verified');
  return b;
}

// REMEDIATION (E): every transition must ship its audit record in the SAME batch (rules use existsAfter/getAfter).
const AUDIT_ACTION = {
  under_review: 'paid_verification_review_started', verified: 'paid_verification_approved',
  rejected: 'paid_verification_rejected', revoked: 'paid_verification_revoked',
};
function addAudit(b, db, actorUid, appId, status, over = {}) {
  b.set(db.doc(`auditLogs/${appId}_${status}`), {
    actorUid, actorEmail: `${actorUid}@t.io`, actorRole: 'test', action: AUDIT_ACTION[status],
    targetType: 'paidVerificationApplication', targetId: appId, summary: 'test', result: 'success', createdAt: ts(), ...over,
  });
  return b;
}
function manualVerifyBatch(db, actorUid, targetUid, isVerified, auditId, over = {}) {
  const b = db.batch();
  b.update(db.doc(`users/${targetUid}`), {
    isVerified, verificationType: isVerified ? 'identity' : 'identity', lastVerificationAuditId: auditId, updatedAt: ts(),
  });
  b.set(db.doc(`auditLogs/${auditId}`), {
    actorUid, actorEmail: `${actorUid}@t.io`, actorRole: 'test',
    action: isVerified ? 'verification_manual_granted' : 'verification_manual_revoked',
    targetType: 'user', targetId: targetUid, summary: 'test', result: 'success', createdAt: ts(), ...over,
  });
  return b;
}
const appSnapshot = (uid) => ({ uid, history: [{ status: 'payment_pending', actorUid: uid, at: new Date().toISOString() }] });

try {
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    for (const [uid, role] of [['mod', 'moderator'], ['sup', 'support_staff'], ['fin', 'finance_manager'], ['adm', 'admin']]) {
      await d.doc(`adminRoles/${uid}`).set({ uid, email: `${uid}@t.io`, role, assignedBy: 'super_1', createdAt: new Date() });
    }
    for (const u of ['alice', 'bob', 'carol', 'dave', 'adm']) await d.doc(`users/${u}`).set(user(u));
    await d.doc('verificationConfig/settings').set(config);
  });

  const alice = ctx('alice'), bob = ctx('bob'), carol = ctx('carol'), dave = ctx('dave');
  const mod = ctx('mod'), sup = ctx('sup'), fin = ctx('fin'), adm = ctx('adm');
  const superDb = ctx('super_1', 'omor.faruk.sojol.2@gmail.com');
  const anon = testEnv.unauthenticatedContext().firestore();

  await runTest('config: signed-out cannot read; signed-in can; only Super Admin writes (valid shape only)', async () => {
    await assertFails(anon.doc('verificationConfig/settings').get());
    await assertSucceeds(alice.doc('verificationConfig/settings').get());
    await assertFails(fin.doc('verificationConfig/settings').update({ feeAmount: 1, updatedBy: 'fin', updatedAt: ts() }));
    await assertFails(alice.doc('verificationConfig/settings').set({ ...config, updatedBy: 'alice', updatedAt: ts() }));
    await assertFails(superDb.doc('verificationConfig/settings').set({ ...config, feeAmount: -5, updatedBy: 'super_1', updatedAt: ts() }));
    await assertSucceeds(superDb.doc('verificationConfig/settings').set({ ...config, updatedBy: 'super_1', updatedAt: ts() }));
  });

  await runTest('user can submit a valid claim (application + status + lock) — and stays unverified', async () => {
    await assertSucceeds(submitBatch(alice, 'alice', 'appA').commit());
    const snap = await testEnv.withSecurityRulesDisabled((c) => c.firestore().doc('users/alice').get());
    if (snap.data().isVerified !== false) throw new Error('submission must not verify the user');
  });

  await runTest('forged submissions are denied', async () => {
    await assertFails(submitBatch(bob, 'bob', 'appB1', { app: { amount: 1 }, transactionId: 'FORGED0001' }).commit()); // wrong fee
    await assertFails(submitBatch(bob, 'bob', 'appB2', { method: 'nagad', transactionId: 'NAGAD0001' }).commit()); // disabled method
    await assertFails(submitBatch(bob, 'bob', 'appB3', { app: { status: 'verified' }, status: { status: 'verified' }, transactionId: 'FORGED0003' }).commit());
    await assertFails(submitBatch(bob, 'bob', 'appB4', { skipClaim: true, transactionId: 'FORGED0004' }).commit()); // no lock
    await assertFails(submitBatch(bob, 'bob', 'appB5', { app: { uid: 'alice' }, transactionId: 'FORGED0005' }).commit()); // someone else's
    await assertFails(submitBatch(bob, 'bob', 'appB6', { transactionId: 'lower0006' }).commit()); // not normalized
  });

  await runTest('duplicate transaction ID cannot be claimed by another user', async () => {
    await assertFails(submitBatch(bob, 'bob', 'appB7', { transactionId: 'TXN123456' }).commit());
  });

  await runTest('user with an open application cannot open a second one', async () => {
    await assertFails(submitBatch(alice, 'alice', 'appA2', { transactionId: 'SECOND0001' }).commit());
  });

  await runTest('users cannot self-verify, edit claims, or read others’ applications', async () => {
    await assertFails(alice.doc('users/alice').update({ isVerified: true }));
    await assertFails(alice.doc('paidVerificationApplications/appA').update({ status: 'verified', updatedAt: ts() }));
    await assertFails(alice.doc('verificationStatus/alice').update({ status: 'verified', updatedAt: ts() }));
    await assertFails(bob.doc('paidVerificationApplications/appA').get());
    await assertFails(alice.doc('paymentClaims/bkash__TXN123456').get());
    await assertSucceeds(alice.doc('paidVerificationApplications/appA').get());
  });

  await runTest('moderator cannot approve payments; app update alone (no status/user pair) is denied for all', async () => {
    const approve = (db, who) => db.doc('paidVerificationApplications/appA').update({
      status: 'verified', reviewedBy: who, reviewedAt: ts(), approvedAt: ts(), updatedAt: ts(),
      history: appSnapshot('alice').history,
    });
    await assertFails(approveBatch(mod, 'mod', appSnapshot('alice'), 'appA').commit());
    await assertFails(approve(adm, 'adm')); // not paired with verificationStatus
  });

  await runTest('finance cannot flip isVerified on a user without a matching verified status', async () => {
    await assertFails(fin.doc('users/carol').update({ isVerified: true, verificationType: 'paid', updatedAt: ts() }));
  });

  await runTest('finance/admin can start review, then approve atomically; user becomes verified', async () => {
    const b = fin.batch();
    b.update(fin.doc('paidVerificationApplications/appA'), { status: 'under_review', reviewedBy: 'fin', history: appSnapshot('alice').history, updatedAt: ts() });
    b.set(fin.doc('verificationStatus/alice'), { uid: 'alice', status: 'under_review', applicationId: 'appA', updatedAt: ts() });
    addAudit(b, fin, 'fin', 'appA', 'under_review');
    await assertSucceeds(b.commit());
    await assertSucceeds(approveBatch(fin, 'fin', appSnapshot('alice'), 'appA').commit());
    const snap = await testEnv.withSecurityRulesDisabled((c) => c.firestore().doc('users/alice').get());
    if (snap.data().isVerified !== true) throw new Error('expected alice verified');
  });

  await runTest('verified user cannot submit another claim', async () => {
    await assertFails(submitBatch(alice, 'alice', 'appA3', { transactionId: 'THIRD00001' }).commit());
  });

  await runTest('administrators cannot approve their own application', async () => {
    await assertSucceeds(submitBatch(adm, 'adm', 'appAdm', { transactionId: 'ADMIN00001' }).commit());
    await assertFails(approveBatch(adm, 'adm', appSnapshot('adm'), 'appAdm').commit());
  });

  await runTest('reject requires a reason; rejected user may resubmit with a new transaction ID', async () => {
    await assertSucceeds(submitBatch(carol, 'carol', 'appC', { transactionId: 'CAROL00001' }).commit());
    const bad = fin.batch();
    bad.update(fin.doc('paidVerificationApplications/appC'), { status: 'rejected', reviewedBy: 'fin', reviewedAt: ts(), history: appSnapshot('carol').history, updatedAt: ts() });
    bad.set(fin.doc('verificationStatus/carol'), { uid: 'carol', status: 'rejected', applicationId: 'appC', updatedAt: ts() });
    await assertFails(bad.commit()); // no rejectionReason
    const good = fin.batch();
    good.update(fin.doc('paidVerificationApplications/appC'), { status: 'rejected', reviewedBy: 'fin', reviewedAt: ts(), rejectionReason: 'No matching payment', history: appSnapshot('carol').history, updatedAt: ts() });
    good.set(fin.doc('verificationStatus/carol'), { uid: 'carol', status: 'rejected', applicationId: 'appC', updatedAt: ts() });
    addAudit(good, fin, 'fin', 'appC', 'rejected');
    await assertSucceeds(good.commit());
    await assertFails(submitBatch(carol, 'carol', 'appC2', { transactionId: 'CAROL00001' }).commit()); // same txn stays locked
    await assertSucceeds(submitBatch(carol, 'carol', 'appC2', { transactionId: 'CAROL00002' }).commit());
  });

  await runTest('revoke: admin can revoke (application + status + user in one batch); moderator cannot touch paid status', async () => {
    const b = adm.batch();
    b.update(adm.doc('paidVerificationApplications/appA'), { status: 'revoked', revokedBy: 'adm', revokedAt: ts(), revokeReason: 'Chargeback', history: appSnapshot('alice').history, updatedAt: ts() });
    b.set(adm.doc('verificationStatus/alice'), { uid: 'alice', status: 'revoked', applicationId: 'appA', updatedAt: ts() });
    b.update(adm.doc('users/alice'), { isVerified: false, updatedAt: ts() });
    addAudit(b, adm, 'adm', 'appA', 'revoked');
    await assertSucceeds(b.commit());
    await assertFails(mod.doc('verificationStatus/alice').update({ status: 'verified', updatedAt: ts() }));
    const snap = await testEnv.withSecurityRulesDisabled((c) => c.firestore().doc('users/alice').get());
    if (snap.data().isVerified !== false) throw new Error('expected alice unverified after revoke');
  });

  await runTest('applications and status pointers can never be deleted; only Super Admin can release a transaction lock', async () => {
    await assertFails(adm.doc('paidVerificationApplications/appA').delete());
    await assertFails(adm.doc('verificationStatus/alice').delete());
    await assertFails(adm.doc('paymentClaims/bkash__TXN123456').delete());
    await assertSucceeds(superDb.doc('paymentClaims/bkash__TXN123456').delete());
  });


  // ---------------- REMEDIATION D + E (new) ----------------
  await runTest('E: approval without its audit record is denied; wrong action / wrong actor audit is denied; correct audit succeeds', async () => {
    await assertSucceeds(submitBatch(dave, 'dave', 'appD', { transactionId: 'DAVE000001' }).commit());
    const snap = appSnapshot('dave');
    await assertFails(approveBatch(fin, 'fin', { ...snap, noAudit: true }, 'appD').commit()); // no audit
    const wrongAction = approveBatch(fin, 'fin', { ...snap, noAudit: true }, 'appD');
    addAudit(wrongAction, fin, 'fin', 'appD', 'verified', { action: 'paid_verification_rejected' });
    await assertFails(wrongAction.commit());
    const wrongActor = approveBatch(fin, 'fin', { ...snap, noAudit: true }, 'appD');
    addAudit(wrongActor, fin, 'fin', 'appD', 'verified', { actorUid: 'adm' });
    await assertFails(wrongActor.commit());
    const wrongTarget = approveBatch(fin, 'fin', { ...snap, noAudit: true }, 'appD');
    addAudit(wrongTarget, fin, 'fin', 'appD', 'verified', { targetId: 'someOtherApp' });
    await assertFails(wrongTarget.commit());
    await assertSucceeds(approveBatch(fin, 'fin', snap, 'appD').commit());
  });

  await runTest('E: audit records are append-only (no update / delete) and paid_verification_* actions cannot be forged by moderators', async () => {
    await assertFails(fin.doc('auditLogs/appD_verified').update({ summary: 'tampered' }));
    await assertFails(fin.doc('auditLogs/appD_verified').delete());
    await assertFails(superDb.doc('auditLogs/appD_verified').delete());
    await assertFails(mod.doc('auditLogs/forged1').set({
      actorUid: 'mod', action: 'paid_verification_approved', targetType: 'paidVerificationApplication', targetId: 'appX',
      summary: 'forged', createdAt: ts(),
    }));
    await assertSucceeds(mod.doc('auditLogs/legit1').set({
      actorUid: 'mod', action: 'user_warning_issued', targetType: 'user', targetId: 'bob', summary: 'ok', createdAt: ts(),
    }));
  });

  await runTest('D: moderator / support_staff / finance / admin cannot change users.isVerified through the legacy path (even with an audit record)', async () => {
    for (const [db, who] of [[mod, 'mod'], [sup, 'sup'], [fin, 'fin'], [adm, 'adm']]) {
      await assertFails(manualVerifyBatch(db, who, 'bob', true, `um_bob_${who}`).commit());
      await assertFails(db.doc('users/bob').update({ isVerified: true, verificationType: 'identity', updatedAt: ts() })); // bare write
    }
    const snap = await testEnv.withSecurityRulesDisabled((c) => c.firestore().doc('users/bob').get());
    if (snap.data().isVerified !== false) throw new Error('bob must remain unverified');
  });

  await runTest('D: users cannot verify themselves or set lastVerificationAuditId', async () => {
    await assertFails(manualVerifyBatch(bob, 'bob', 'bob', true, 'um_bob_self').commit());
    await assertFails(bob.doc('users/bob').update({ lastVerificationAuditId: 'x', updatedAt: ts(), bio: 'x' }));
  });

  await runTest('D+E: Super Admin manual grant works only together with a matching audit record', async () => {
    await assertFails(superDb.doc('users/bob').update({ isVerified: true, verificationType: 'identity', lastVerificationAuditId: 'um_none', updatedAt: ts() })); // audit missing
    await assertFails(manualVerifyBatch(superDb, 'super_1', 'bob', true, 'um_bob_a', { targetId: 'carol' }).commit()); // wrong target
    await assertFails(manualVerifyBatch(superDb, 'super_1', 'bob', true, 'um_bob_b', { action: 'verification_manual_revoked' }).commit()); // wrong action
    await assertFails(manualVerifyBatch(superDb, 'super_1', 'bob', true, 'um_bob_c', { actorUid: 'adm' }).commit()); // wrong actor
    await assertSucceeds(manualVerifyBatch(superDb, 'super_1', 'bob', true, 'um_bob_ok').commit());
    await assertSucceeds(manualVerifyBatch(superDb, 'super_1', 'bob', false, 'um_bob_rev').commit());
  });

  void dave;
} finally {
  await testEnv.cleanup();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
