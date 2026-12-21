/**
 * Defence-in-depth for POST /api/messages/relay (audit SEC-02).
 *
 * LIMITATION (documented, not hidden): conversation membership is stored in Firestore, which this backend
 * cannot read (no Admin SDK/participants table), so a real "is the sender a member" check is BLOCKED here.
 * This guard only bounds the blast radius: it caps and validates recipients, removes duplicates/self, and
 * constrains the message-type string. Full fix = verify membership server-side against the real conversation.
 */
export const MAX_RELAY_RECIPIENTS = 50;
const SAFE_ID = /^[a-zA-Z0-9_\-:.]{1,128}$/;
const SAFE_TYPE = /^[a-z][a-z0-9_]{0,23}$/;

export interface RelayInput {
  recipientIds: string[];
  messageType: string;
  dropped: { invalid: number; duplicate: number; self: number; overLimit: number };
}

export function sanitizeRelayRequest(body: any, senderUid: string, max: number = MAX_RELAY_RECIPIENTS): RelayInput {
  const raw: unknown[] = Array.isArray(body?.recipientIds) ? body.recipientIds : [];
  const dropped = { invalid: 0, duplicate: 0, self: 0, overLimit: 0 };
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of raw) {
    if (typeof r !== 'string' || !SAFE_ID.test(r)) { dropped.invalid++; continue; }
    if (r === senderUid) { dropped.self++; continue; }
    if (seen.has(r)) { dropped.duplicate++; continue; }
    seen.add(r);
    if (out.length >= max) { dropped.overLimit++; continue; }
    out.push(r);
  }
  const t = typeof body?.type === 'string' ? body.type : 'text';
  return { recipientIds: out, messageType: SAFE_TYPE.test(t) ? t : 'text', dropped };
}
