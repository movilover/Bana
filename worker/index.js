// BANA media cleanup Worker. Secrets: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET,
// FIREBASE_SERVICE_ACCOUNT (JSON), FIREBASE_WEB_API_KEY, ADMIN_UIDS (comma separated).
const PROJECT = 'bana-a5770', ORIGIN = 'https://movilover.github.io'; // default when ALLOWED_ORIGINS is unset
const DOCS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const b64 = (x) => btoa(typeof x === 'string' ? x : String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function googleToken(env) {
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT), now = Math.floor(Date.now() / 1000);
  const body = `${b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: sa.token_uri, iat: now, exp: now + 3600 }))}`;
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(body));
  const r = await fetch(sa.token_uri, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${body}.${b64(sig)}` }) });
  return (await r.json()).access_token;
}

const fs = async (token, url, init = {}) => {
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Firestore ${r.status}`);
  return r.json();
};
const val = (v) => v?.stringValue ?? v?.timestampValue ?? v?.arrayValue?.values?.map(val) ??
  (v?.mapValue ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, val(x)])) : undefined);
const query = async (token, collectionId, field, op, value, limit = 5) =>
  (await fs(token, `${DOCS}:runQuery`, { method: 'POST', body: JSON.stringify({ structuredQuery: { from: [{ collectionId }], where: { fieldFilter: { field: { fieldPath: field }, op, value } }, limit } }) }))
    .filter((x) => x.document).map((x) => x.document);

/** Destroys a doc's Cloudinary files, but only ones uploaded for that doc and not used elsewhere. */
async function destroyMedia(env, token, collectionId, doc) {
  const d = val({ mapValue: doc });
  const urls = [...new Set([d.mediaUrl, d.videoUrl, d.audioUrl, ...(d.mediaUrls || [])].filter(Boolean))];
  if (!urls.length) return;
  const highlights = await query(token, 'storyHighlights', 'ownerId', 'EQUAL', { stringValue: d.authorId }, 50);
  const kept = JSON.stringify(highlights.map((h) => val({ mapValue: h })));
  const cloud = env.CLOUDINARY_CLOUD_NAME;
  for (const url of urls) {
    const m = url.match(/^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|video)\/upload\/(?:.*?\/)?v\d+\/([^?#]+)\.\w+$/);
    if (!m || m[1] !== cloud || kept.includes(url)) continue;
    const [, , type, publicId] = m;
    // Ownership check: the asset must have been uploaded within the hour before this doc was created.
    const info = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/resources/${type}/upload/${publicId}`, { headers: { Authorization: `Basic ${btoa(`${env.CLOUDINARY_API_KEY}:${env.CLOUDINARY_API_SECRET}`)}` } });
    if (!info.ok) continue;
    const age = Date.parse(doc.createTime) - Date.parse((await info.json()).created_at);
    if (!(age > -60000 && age < 3600000)) continue;
    const params = { invalidate: 'true', public_id: publicId, timestamp: String(Math.floor(Date.now() / 1000)) };
    const toSign = Object.entries(params).map(([k, v]) => `${k}=${v}`).join('&') + env.CLOUDINARY_API_SECRET;
    const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(toSign));
    const signature = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${type}/destroy`, { method: 'POST', body: new URLSearchParams({ ...params, api_key: env.CLOUDINARY_API_KEY, signature }) });
    if (!r.ok) throw new Error(`Cloudinary ${r.status}`);
  }
}

// Best-effort limit per Worker instance: 20 requests a minute per IP.
const hits = new Map();
function limited(ip) {
  const now = Date.now(), h = hits.get(ip);
  if (hits.size > 5000) hits.clear();
  if (!h || now - h.start > 60000) return hits.set(ip, { start: now, n: 1 }), false;
  return ++h.n > 20;
}

export default {
  async fetch(request, env) {
    const allowed = (env.ALLOWED_ORIGINS || ORIGIN).split(',').map((o) => o.trim()).filter((o) => /^https:\/\/[^/*]+$/.test(o));
    const asked = request.headers.get('Origin');
    const headers = { 'Access-Control-Allow-Origin': allowed.includes(asked) ? asked : allowed[0], Vary: 'Origin', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' };
    const reply = (status, text) => new Response(text, { status, headers });
    if (!allowed.includes(asked)) return new Response('Origin not allowed', { status: 403 });
    if (limited(request.headers.get('CF-Connecting-IP'))) return reply(429, 'Too many requests');
    if (request.method === 'OPTIONS') return new Response(null, { headers });
    if (request.method !== 'POST') return reply(405, 'POST only');
    try {
      const idToken = (request.headers.get('Authorization') || '').replace('Bearer ', '');
      const who = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${env.FIREBASE_WEB_API_KEY}`, { method: 'POST', headers: { Referer: `${ORIGIN}/` }, body: JSON.stringify({ idToken }) });
      const uid = who.ok ? (await who.json()).users?.[0]?.localId : null;
      if (!uid) return reply(401, 'Sign in required');
      const { collection, id } = await request.json();
      if (!['posts', 'reels', 'stories'].includes(collection) || !/^[\w-]{1,128}$/.test(id)) return reply(400, 'Bad request');
      const token = await googleToken(env);
      const doc = await fs(token, `${DOCS}/${collection}/${id}`);
      if (val(doc.fields.authorId) !== uid && !(env.ADMIN_UIDS || '').split(',').includes(uid)) return reply(403, 'Not allowed');
      await destroyMedia(env, token, collection, doc);
      return reply(200, 'ok');
    } catch (e) {
      console.error(e.message);
      return reply(500, 'Cleanup failed');
    }
  },
  async scheduled(event, env) {
    const token = await googleToken(env);
    // Paid badges end on their own: clear the flag and allow the user to apply again.
    for (const u of await query(token, 'users', 'verifiedUntil', 'LESS_THAN', { timestampValue: new Date().toISOString() }, 5)) {
      const uid = u.name.split('/').pop();
      if (val(u.fields.verificationType) !== 'paid') {
        const stale = ['verifiedUntil', 'badgeIcon', 'badgeColor'].map((f) => `updateMask.fieldPaths=${f}`).join('&');
        await fs(token, `https://firestore.googleapis.com/v1/${u.name}?${stale}`, { method: 'PATCH', body: '{"fields":{}}' });
        continue;
      }
      const mask = ['isVerified', 'verifiedUntil', 'badgeIcon', 'badgeColor'].map((f) => `updateMask.fieldPaths=${f}`).join('&');
      await fs(token, `https://firestore.googleapis.com/v1/${u.name}?${mask}`, { method: 'PATCH', body: JSON.stringify({ fields: { isVerified: { booleanValue: false } } }) });
      await fs(token, `${DOCS}/verificationStatus/${uid}?updateMask.fieldPaths=status`, { method: 'PATCH', body: JSON.stringify({ fields: { status: { stringValue: 'revoked' } } }) });
    }
    // Expired stories are only hidden by the app. They are deleted only if a number of days is set.
    if (!/^\d+$/.test(env.KEEP_ARCHIVE_DAYS || '')) return;
    const cutoff = new Date(Date.now() - Number(env.KEEP_ARCHIVE_DAYS || 0) * 86400000).toISOString();
    // Small batch: the free plan limits how many requests one run may make.
    for (const doc of await query(token, 'stories', 'expiresAt', 'LESS_THAN', { timestampValue: cutoff }, 6)) {
      try {
        await destroyMedia(env, token, 'stories', doc);
        await fs(token, `https://firestore.googleapis.com/v1/${doc.name}`, { method: 'DELETE' });
      } catch (e) {
        console.error(doc.name, e.message);
      }
    }
  },
};
