// Integrity check: required files, referenced paths, JSON and rules bracket balance. No dependencies.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
const problems = [];
const need = (p, why) => existsSync(p) || problems.push(`missing ${p}${why ? ` (${why})` : ''}`);
const json = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { problems.push(`${p}: ${e.message}`); return {}; } };

`package.json package-lock.json admin/package.json admin/package-lock.json index.html admin/index.html src/main.tsx admin/src/main.tsx
scripts/build-all.mjs worker/index.js worker/wrangler.toml render.yaml vercel.json backend/package.json public/app-release.json
android/settings.gradle android/app/build.gradle android/app/src/main/AndroidManifest.xml
android/app/src/main/java/io/github/movilover/bana/MainActivity.java android/app/src/main/res/drawable/icon.png
.github/workflows/deploy-pages.yml .github/workflows/deploy-worker.yml .github/workflows/build-android-apk.yml`.split(/\s+/).forEach((p) => need(p));

const fb = json('firebase.json');
[fb.firestore?.rules, fb.firestore?.indexes, fb.storage?.rules].forEach((p) => p && need(p, 'firebase.json'));
if (json('.firebaserc').projects?.default !== 'bana-a5770') problems.push('.firebaserc must point to bana-a5770');
if (!readFileSync('worker/index.js', 'utf8').includes("PROJECT = 'bana-a5770'")) problems.push('worker/index.js must use bana-a5770');
json('vercel.json'); json('public/app-release.json'); json('firestore.indexes.json');
for (const dir of ['public', 'admin/public']) {
  for (const icon of json(`${dir}/manifest.webmanifest`).icons || []) need(`${dir}/${icon.src}`, 'manifest');
}
for (const f of readdirSync('.github/workflows')) {
  for (const [, p] of readFileSync(`.github/workflows/${f}`, 'utf8').matchAll(/\bnode (scripts\/[\w./-]+)/g)) need(p, f);
}
for (const f of ['firestore.rules', 'storage.rules']) {
  const code = readFileSync(f, 'utf8').replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
  for (const [a, b] of ['{}', '()', '[]']) {
    if (code.split(a).length !== code.split(b).length) problems.push(`${f}: unbalanced ${a}${b}`);
  }
}
console.log(problems.length ? problems.join('\n') : 'Preflight OK');
process.exit(problems.length ? 1 : 0);
