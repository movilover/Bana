// node --experimental-strip-types --test tests/verification/messenger-nav.logic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { planOpenChat, planLeaveChat } from '../../src/lib/messengerNav.ts';

// A tiny browser-history model with the same push / replace / back semantics as react-router.
class History {
  constructor(start) { this.stack = [{ path: start, state: null }]; this.i = 0; }
  get cur() { return this.stack[this.i]; }
  push(path, state) { this.stack = this.stack.slice(0, this.i + 1); this.stack.push({ path, state }); this.i++; }
  replace(path, state) { this.stack[this.i] = { path, state }; }
  back() { if (this.i > 0) this.i--; }
}
const openChat = (h, id) => { const p = planOpenChat(h.cur.path.startsWith('/messages/')); (p.replace ? h.replace : h.push).call(h, `/messages/${id}`, p.state); };
const leaveChat = (h) => { if (planLeaveChat(h.cur.state) === 'history-back') h.back(); else h.replace('/messages', null); };

test('Home → Messenger → chat: back arrow lands on the list, then ONE more back leaves Messenger (2 presses total)', () => {
  const h = new History('/discover'); h.push('/messages', null); openChat(h, 'a');
  leaveChat(h); assert.equal(h.cur.path, '/messages');
  h.back(); assert.equal(h.cur.path, '/discover');
});

test('browser Back from a chat also goes straight to the list, then out', () => {
  const h = new History('/discover'); h.push('/messages', null); openChat(h, 'a');
  h.back(); assert.equal(h.cur.path, '/messages'); h.back(); assert.equal(h.cur.path, '/discover');
});

test('the old bug is gone: opening and closing chats repeatedly never stacks history', () => {
  const h = new History('/discover'); h.push('/messages', null);
  for (let n = 0; n < 5; n++) { openChat(h, 'c' + n); leaveChat(h); }
  // forward entries are not reachable with Back, so what matters is how deep we are: still just on the list
  assert.equal(h.i, 1);
  assert.equal(h.cur.path, '/messages');
  h.back(); assert.equal(h.cur.path, '/discover');
});

test('switching chats while one is open replaces it instead of piling up', () => {
  const h = new History('/discover'); h.push('/messages', null); openChat(h, 'a'); openChat(h, 'b'); openChat(h, 'c');
  assert.equal(h.stack.length, 3);
  leaveChat(h); assert.equal(h.cur.path, '/messages'); h.back(); assert.equal(h.cur.path, '/discover');
});

test('chat opened from a profile: back arrow replaces with the list; next back returns to the profile', () => {
  const h = new History('/discover'); h.push('/profile/sam', null); h.push('/messages/x', null);
  leaveChat(h); assert.equal(h.cur.path, '/messages'); assert.equal(h.stack.length, 3);
  h.back(); assert.equal(h.cur.path, '/profile/sam');
});

test('plan helpers', () => {
  assert.deepEqual(planOpenChat(false), { state: { fromList: true }, replace: false });
  assert.deepEqual(planOpenChat(true), { state: { fromList: true }, replace: true });
  assert.equal(planLeaveChat(undefined), 'replace-with-list');
  assert.equal(planLeaveChat({ fromList: true }), 'history-back');
});
