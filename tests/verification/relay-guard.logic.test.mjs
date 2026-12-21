import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRelayRequest, MAX_RELAY_RECIPIENTS } from '../../backend/src/services/relayGuard.ts';
test('drops self, duplicates, invalid ids and non-strings', () => {
  const r = sanitizeRelayRequest({ recipientIds: ['a', 'a', 'me', 5, '../x', '', 'b'], type: 'text' }, 'me');
  assert.deepEqual(r.recipientIds, ['a', 'b']);
  assert.deepEqual(r.dropped, { invalid: 3, duplicate: 1, self: 1, overLimit: 0 });
});
test('caps recipients', () => {
  const ids = Array.from({ length: 500 }, (_, i) => 'u' + i);
  const r = sanitizeRelayRequest({ recipientIds: ids }, 'me');
  assert.equal(r.recipientIds.length, MAX_RELAY_RECIPIENTS); assert.equal(r.dropped.overLimit, 450);
});
test('non-array / missing input is safe; message type is constrained', () => {
  assert.deepEqual(sanitizeRelayRequest({ recipientIds: 'a' }, 'me').recipientIds, []);
  assert.deepEqual(sanitizeRelayRequest(undefined, 'me').recipientIds, []);
  assert.equal(sanitizeRelayRequest({ recipientIds: ['a'], type: 'voice' }, 'me').messageType, 'voice');
  assert.equal(sanitizeRelayRequest({ recipientIds: ['a'], type: '<script>' }, 'me').messageType, 'text');
});
