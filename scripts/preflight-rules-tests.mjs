// Preflight for `npm run test:rules`: fails fast with plain instructions instead of a cryptic emulator error.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
const problems = [];
const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32' });
const major = Number(process.versions.node.split('.')[0]);
if (major < 20) problems.push(`Node ${process.versions.node} is too old. Use Node 20+ (CI uses 24).`);
const fb = run('firebase', ['--version']);
if (fb.status !== 0) problems.push('Firebase CLI not found. Install it: npm install -g firebase-tools   (then: firebase --version)');
const java = run('java', ['-version']);
if (java.status !== 0) problems.push('Java not found. The Firestore emulator needs a JRE (Java 21+ recommended; 11+ for older firebase-tools). Check: java -version');
if (!fs.existsSync(new URL('../tests/security/node_modules/@firebase/rules-unit-testing', import.meta.url))) problems.push('Dependencies missing. Run: npm --prefix tests/security ci');
if (problems.length) {
  console.error('\ntest:rules cannot start:\n - ' + problems.join('\n - ') + '\n\nFull setup: docs/TESTING_AND_DEPLOYMENT_GUIDE.md');
  process.exit(1);
}
console.log(`Preflight OK (node ${process.versions.node}, firebase ${String(fb.stdout).trim()}, java found). Starting emulators — nothing is deployed and production data is never touched.`);
