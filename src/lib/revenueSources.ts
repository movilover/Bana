/**
 * Phase 03 — persistence for admin-configured revenue sources.
 * Doc: adminSettings/revenueSources (NEW). History: revenueSourceHistory/{auto} written in the SAME transaction.
 * Fail closed: any read error => every source treated as disabled. Nothing is ever defaulted to "on".
 * NOTE: Firestore rules for these documents are not part of this package (see docs/BANA_BLOCKER_MANIFEST.md).
 */
import { collection, doc, getDoc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { createDefaultRevenueSources, isSourceActive, type RevenueSourceKey, type RevenueSourcesConfig } from '@/src/lib/creatorLedger';

export const REVENUE_SOURCES_DOC = ['adminSettings', 'revenueSources'] as const;

function normalize(raw: any): RevenueSourcesConfig {
  const base = createDefaultRevenueSources();
  const src = raw && typeof raw === 'object' && raw.sources && typeof raw.sources === 'object' ? raw.sources : {};
  (Object.keys(base) as RevenueSourceKey[]).forEach((k) => {
    const c = src[k];
    if (!c || typeof c !== 'object') return;
    base[k] = {
      enabled: c.enabled === true,
      creatorSharePct: typeof c.creatorSharePct === 'number' && Number.isFinite(c.creatorSharePct) ? c.creatorSharePct : null,
      currency: typeof c.currency === 'string' && c.currency.trim() ? c.currency.trim().toUpperCase() : null,
      fundingConfirmed: c.fundingConfirmed === true,
    };
  });
  return base;
}

export async function fetchRevenueSources(): Promise<{ config: RevenueSourcesConfig; version: number; error?: string }> {
  try {
    const snap = await getDoc(doc(db, ...REVENUE_SOURCES_DOC));
    if (!snap.exists()) return { config: createDefaultRevenueSources(), version: 0 };
    const d = snap.data() as any;
    return { config: normalize(d), version: Number.isInteger(d.version) ? d.version : 0 };
  } catch (e: any) {
    return { config: createDefaultRevenueSources(), version: 0, error: String(e?.message || e) };
  }
}

/** Human-readable problems for a config the admin is about to save. A partially configured enabled source is rejected. */
export function validateRevenueSources(cfg: RevenueSourcesConfig): string[] {
  const errs: string[] = [];
  (Object.keys(cfg) as RevenueSourceKey[]).forEach((k) => {
    const c = cfg[k];
    if (!c.enabled) return;
    if (!(typeof c.creatorSharePct === 'number' && c.creatorSharePct > 0 && c.creatorSharePct <= 100)) errs.push(`${k}: set a creator percentage above 0 and up to 100.`);
    if (!c.currency || c.currency.length < 3) errs.push(`${k}: set a currency code (e.g. USD).`);
    if (!c.fundingConfirmed) errs.push(`${k}: confirm that real funding exists for this source.`);
    if (!isSourceActive(cfg, k) && errs.length === 0) errs.push(`${k}: incomplete configuration.`);
  });
  return errs;
}

export async function saveRevenueSources(p: { next: RevenueSourcesConfig; expectedVersion: number; adminUid: string; reason: string }): Promise<number> {
  if (p.reason.trim().length < 3) throw new Error('A short reason is required.');
  const errs = validateRevenueSources(p.next);
  if (errs.length) throw new Error(errs.join(' '));
  const ref = doc(db, ...REVENUE_SOURCES_DOC);
  return runTransaction(db, async (tx) => {
    const cur = await tx.get(ref);
    const storedVersion = cur.exists() && Number.isInteger((cur.data() as any).version) ? (cur.data() as any).version : 0;
    if (storedVersion !== p.expectedVersion) throw new Error('Revenue sources changed since you opened this page. Reload and try again.');
    const before = cur.exists() ? normalize(cur.data()) : createDefaultRevenueSources();
    const v = storedVersion + 1;
    tx.set(ref, { sources: p.next, version: v, updatedBy: p.adminUid, updatedAt: serverTimestamp() });
    tx.set(doc(collection(db, 'revenueSourceHistory')), { version: v, before, after: p.next, changedBy: p.adminUid, reason: p.reason.trim(), createdAt: serverTimestamp() });
    return v;
  });
}
