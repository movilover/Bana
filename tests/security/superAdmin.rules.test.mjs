// Super Admin bootstrap / RBAC rules tests (needs the Firestore emulator; NOT executed where authored):
//   firebase emulators:exec --only firestore "node tests/security/superAdmin.rules.test.mjs"
import fs from 'node:fs';
import path from 'node:path';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const ts = () => firebase.firestore.FieldValue.serverTimestamp();
const testEnv = await initializeTestEnvironment({
  projectId: 'bana-superadmin-rules-test',
  firestore: { rules, host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1', port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080) },
});
const results = [];
async function runTest(name, fn) { try { await fn(); results.push(true); console.log(`PASS: ${name}`); } catch (e) { results.push(false); console.error(`FAIL: ${name}`, e); } }
const ctx = (uid, email = `${uid}@t.io`) => testEnv.authenticatedContext(uid, { email_verified: true, email }).firestore();
const BOOT = 'omor.faruk.sojol.2@gmail.com';
const role = (uid, r, by) => ({ uid, email: `${uid}@t.io`, role: r, assignedBy: by, createdAt: ts(), updatedAt: ts() });

try {
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    await d.doc('adminRoles/mod').set({ uid: 'mod', email: 'mod@t.io', role: 'moderator', assignedBy: 's', createdAt: new Date() });
    await d.doc('adminRoles/adm').set({ uid: 'adm', email: 'adm@t.io', role: 'admin', assignedBy: 's', createdAt: new Date() });
    for (const u of ['boot', 'mod', 'adm', 'bob', 'sa2']) await d.doc(`users/${u}`).set({ uid: u, username: `${u}_x`, displayName: u, isVerified: false, isCreator: false, accountStatus: 'active', followersCount: 0, followingCount: 0, createdAt: new Date() });
  });
  const boot = ctx('boot', BOOT), bob = ctx('bob'), mod = ctx('mod'), adm = ctx('adm');
  const impostor = ctx('imp', 'someone.else@gmail.com');
  const unverified = testEnv.authenticatedContext('boot2', { email_verified: false, email: BOOT }).firestore();

  await runTest('ordinary users, moderators and admins cannot grant roles or touch the bootstrap switch (no client-side escalation)', async () => {
    await assertFails(bob.doc('adminRoles/bob').set(role('bob', 'super_admin', 'bob')));
    await assertFails(mod.doc('adminRoles/mod').set(role('mod', 'super_admin', 'mod')));
    await assertFails(adm.doc('adminRoles/adm').set(role('adm', 'super_admin', 'adm')));
    await assertFails(adm.doc('adminRoles/bob').set(role('bob', 'admin', 'adm')));
    await assertFails(bob.doc('adminBootstrap/state').set({ disabled: false, updatedAt: ts() }));
    await assertFails(adm.doc('adminBootstrap/state').set({ disabled: true, updatedAt: ts() }));
  });

  await runTest('a look-alike e-mail or an UNVERIFIED bootstrap e-mail is not a Super Admin', async () => {
    await assertFails(impostor.doc('adminRoles/imp').set(role('imp', 'super_admin', 'imp')));
    await assertFails(unverified.doc('adminRoles/boot2').set(role('boot2', 'super_admin', 'boot2')));
  });

  await runTest('bootstrap Super Admin can create its own durable super_admin record and assign roles', async () => {
    await assertSucceeds(boot.doc('adminRoles/boot').set(role('boot', 'super_admin', 'boot')));
    await assertSucceeds(boot.doc('adminRoles/bob').set(role('bob', 'moderator', 'boot')));
    await assertFails(boot.doc('adminRoles/sa2').set({ ...role('sa2', 'super_admin', 'boot'), extra: 1 }));        // schema-locked
    await assertFails(boot.doc('adminRoles/sa2').set(role('sa2', 'super_admin', 'someone')));                      // assignedBy must be the actor
  });

  await runTest('lock-out protection: a Super Admin cannot demote or delete their own record', async () => {
    await assertFails(boot.doc('adminRoles/boot').set(role('boot', 'admin', 'boot')));
    await assertFails(boot.doc('adminRoles/boot').delete());
  });

  await runTest('retiring the bootstrap requires a delegated super_admin record; any Super Admin can re-enable it', async () => {
    const lonely = ctx('lonely', BOOT); // bootstrap e-mail but NO durable record
    await assertFails(lonely.doc('adminBootstrap/state').set({ disabled: true, updatedAt: ts() }));
    await assertSucceeds(boot.doc('adminBootstrap/state').set({ disabled: true, updatedAt: ts() }));            // has adminRoles/boot super_admin
  });

  await runTest('after retiring: the bootstrap e-mail alone loses Super Admin power; the delegated Super Admin keeps it', async () => {
    await assertFails(lonely2().doc('adminRoles/zzz').set(role('zzz', 'admin', 'lonely2')));
    await assertSucceeds(boot.doc('adminRoles/sa2').set(role('sa2', 'super_admin', 'boot')));                    // delegated record still works
    await assertSucceeds(boot.doc('adminBootstrap/state').get());
  });

  await runTest('emergency recovery: deleting adminBootstrap/state in the console (rules bypassed) re-activates the bootstrap e-mail', async () => {
    await testEnv.withSecurityRulesDisabled(async (c) => { await c.firestore().doc('adminBootstrap/state').delete(); });
    await assertSucceeds(lonely2().doc('adminRoles/rescued').set(role('rescued', 'admin', 'lonely2')));
  });

  function lonely2() { return ctx('lonely2', BOOT); }
} finally {
  await testEnv.cleanup();
}
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
