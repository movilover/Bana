import test from 'node:test';
import assert from 'node:assert/strict';
import { appendUniqueById, oldestCursor, isExhausted, ADMIN_PAGE_SIZE } from '../../admin/src/lib/adminPaging.ts';
const ts = (ms) => ({ toMillis: () => ms });
test('appendUniqueById skips duplicates and keeps order', () => {
  const r = appendUniqueById([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }, { id: '' }, null]);
  assert.deepEqual(r.merged.map((x) => x.id), ['a', 'b', 'c']); assert.equal(r.added, 1);
});
test('oldestCursor handles Timestamps, numbers, seconds objects and missing fields', () => {
  assert.equal(oldestCursor([{ createdAt: ts(300) }, { createdAt: ts(100) }, { createdAt: ts(200) }]).toMillis(), 100);
  assert.equal(oldestCursor([{ createdAt: 50 }, { createdAt: 20 }]), 20);
  assert.deepEqual(oldestCursor([{ createdAt: { seconds: 5 } }, { createdAt: { seconds: 9 } }]), { seconds: 5 });
  assert.equal(oldestCursor([{}, { createdAt: null }]), null);
  assert.equal(oldestCursor([]), null);
});
test('isExhausted', () => {
  assert.equal(isExhausted(10, ADMIN_PAGE_SIZE, 10), true);
  assert.equal(isExhausted(ADMIN_PAGE_SIZE, ADMIN_PAGE_SIZE, 0), true);
  assert.equal(isExhausted(ADMIN_PAGE_SIZE, ADMIN_PAGE_SIZE, ADMIN_PAGE_SIZE), false);
});
test('paging 120 rows in pages of 50 reaches every row exactly once', () => {
  const all = Array.from({ length: 120 }, (_, i) => ({ id: 'r' + i, createdAt: 1000 - i })); // newest first
  let list = all.slice(0, 50), pages = 1;
  for (;;) {
    const cur = oldestCursor(list);
    const next = all.filter((x) => x.createdAt < cur).slice(0, ADMIN_PAGE_SIZE);
    const { merged, added } = appendUniqueById(list, next);
    list = merged; pages++;
    if (isExhausted(next.length, ADMIN_PAGE_SIZE, added)) break;
  }
  assert.equal(list.length, 120); assert.equal(new Set(list.map((x) => x.id)).size, 120); assert.equal(pages, 3);
});
