// Offline validator for firestore.indexes.json (no network, no Firebase CLI needed). Exit code 1 on any problem.
//   npm run validate:indexes
import fs from 'node:fs';
const file = new URL('../firestore.indexes.json', import.meta.url);
const errors = [];
let data;
try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error('INVALID JSON:', e.message); process.exit(1); }
if (!Array.isArray(data.indexes)) errors.push('"indexes" must be an array');
const seen = new Map();
(data.indexes || []).forEach((ix, n) => {
  const where = `indexes[${n}] (${ix.collectionGroup})`;
  if (typeof ix.collectionGroup !== 'string' || !ix.collectionGroup) errors.push(`${where}: collectionGroup missing`);
  if (!['COLLECTION', 'COLLECTION_GROUP'].includes(ix.queryScope)) errors.push(`${where}: queryScope must be COLLECTION or COLLECTION_GROUP`);
  if (!Array.isArray(ix.fields) || ix.fields.length < 2) errors.push(`${where}: a composite index needs >= 2 fields (single-field indexes are automatic and are rejected by the CLI)`);
  (ix.fields || []).forEach((f, i) => {
    if (typeof f.fieldPath !== 'string' || !f.fieldPath) errors.push(`${where}.fields[${i}]: fieldPath missing`);
    const hasOrder = ['ASCENDING', 'DESCENDING'].includes(f.order);
    const hasArray = f.arrayConfig === 'CONTAINS';
    if (hasOrder === hasArray) errors.push(`${where}.fields[${i}]: exactly one of order (ASCENDING|DESCENDING) or arrayConfig (CONTAINS) is required`);
  });
  const sig = JSON.stringify([ix.collectionGroup, ix.queryScope, ix.fields]);
  if (seen.has(sig)) errors.push(`${where}: duplicate of indexes[${seen.get(sig)}]`);
  seen.set(sig, n);
});
if (data.fieldOverrides !== undefined && !Array.isArray(data.fieldOverrides)) errors.push('"fieldOverrides" must be an array when present');
if (errors.length) { console.error(`firestore.indexes.json: ${errors.length} problem(s)\n - ` + errors.join('\n - ')); process.exit(1); }
const remediation = ['paidVerificationApplications', 'videoStats', 'feedHides'];
const counts = remediation.map((c) => `${c}: ${(data.indexes || []).filter((i) => i.collectionGroup === c).length}`).join(', ');
console.log(`firestore.indexes.json OK — ${data.indexes.length} composite indexes, no duplicates, structure valid (${counts}).`);
console.log('Note: this checks structure only. Whether every app query has an index is verified by running the app (Firestore prints a console link when one is missing).');
