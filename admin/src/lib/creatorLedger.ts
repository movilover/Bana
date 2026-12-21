/**
 * Phase 03 — Creator ledger, wallet, withdrawals and revenue sources (PURE logic, no imports).
 *
 * Principles
 *  - Money is an integer number of minor units (cents/paisa). Never floats.
 *  - The ledger is append-only. A wallet is DERIVED from entries; it is never edited directly.
 *  - Every entry has an idempotency key; replaying the same key can never double-credit.
 *  - Revenue sources are all DISABLED until an admin enables one AND sets a percentage, a currency and
 *    confirms funding. Nothing here invents a share, a rate or an earning.
 *  - Withdrawals can never exceed the available balance and follow a strict state machine.
 *
 * Scope note: this module is the reference implementation (and the tested contract) for a trusted
 * server. In this package no server can run, so the browser only READS ledger data (see audit MON-01).
 */

export type RevenueSourceKey =
  | 'platform_program'
  | 'sponsored_campaign_share'
  | 'external_ad_network'
  | 'brand_deal'
  | 'subscription'
  | 'tips';

export interface RevenueSourceConfig {
  enabled: boolean;
  /** Creator's percentage of the gross revenue of this source. null = not configured. */
  creatorSharePct: number | null;
  /** ISO currency code the admin settled on. null = not configured. */
  currency: string | null;
  /** Admin confirms there is real money behind this source (contract/ad account/budget). */
  fundingConfirmed: boolean;
}

export type RevenueSourcesConfig = Record<RevenueSourceKey, RevenueSourceConfig>;

export const REVENUE_SOURCE_LABELS: Record<RevenueSourceKey, string> = {
  platform_program: 'Platform program / bonus',
  sponsored_campaign_share: 'Share of advertiser spend',
  external_ad_network: 'External ad network',
  brand_deal: 'Brand deals',
  subscription: 'Subscriptions',
  tips: 'Tips / gifts',
};

export function createDefaultRevenueSources(): RevenueSourcesConfig {
  const off = (): RevenueSourceConfig => ({ enabled: false, creatorSharePct: null, currency: null, fundingConfirmed: false });
  return {
    platform_program: off(), sponsored_campaign_share: off(), external_ad_network: off(),
    brand_deal: off(), subscription: off(), tips: off(),
  };
}

/** A source can produce earnings only when fully and explicitly configured. */
export function isSourceActive(cfg: RevenueSourcesConfig, key: RevenueSourceKey): boolean {
  const c = cfg?.[key];
  if (!c || c.enabled !== true || c.fundingConfirmed !== true) return false;
  if (typeof c.creatorSharePct !== 'number' || !Number.isFinite(c.creatorSharePct) || c.creatorSharePct <= 0 || c.creatorSharePct > 100) return false;
  if (typeof c.currency !== 'string' || c.currency.trim().length < 3) return false;
  return true;
}

export interface Split { creatorMinor: number; platformMinor: number }

/** Splits a real gross amount. Returns null when the source is not active (never a guessed split). */
export function splitRevenue(cfg: RevenueSourcesConfig, key: RevenueSourceKey, grossMinor: number): Split | null {
  if (!isSourceActive(cfg, key)) return null;
  if (!Number.isInteger(grossMinor) || grossMinor < 0) return null;
  const pct = cfg[key].creatorSharePct as number;
  const basisPoints = Math.round(pct * 100); // 12.5% -> 1250
  const creatorMinor = Math.floor((grossMinor * basisPoints) / 10_000); // platform keeps the rounding remainder
  return { creatorMinor, platformMinor: grossMinor - creatorMinor };
}

export function toMinor(amount: number): number | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  const m = Math.round(amount * 100);
  return Math.abs(amount * 100 - m) < 1e-6 ? m : null; // reject values with more than 2 decimals
}
export function fromMinor(minor: number): number { return minor / 100; }

// ---------------------------------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------------------------------

export type EntryType = 'earning' | 'adjustment' | 'payout_reserve' | 'payout_release' | 'payout_paid';
export type EntryStatus = 'estimated' | 'pending' | 'confirmed' | 'voided';

export interface LedgerEntry {
  id: string;
  uid: string;
  type: EntryType;
  /** Signed for earning/adjustment (adjustments may be negative). Always positive for payout_* entries. */
  amountMinor: number;
  status: EntryStatus;
  idempotencyKey: string;
  sourceKey?: RevenueSourceKey;
  refId?: string;
}

export interface Wallet {
  estimatedMinor: number;
  pendingMinor: number;
  confirmedMinor: number;
  reservedMinor: number;
  paidMinor: number;
  /** What the creator may withdraw now. Never negative. */
  availableMinor: number;
}

/** Keeps the first entry for each idempotency key (replays are ignored). */
export function dedupeEntries(entries: LedgerEntry[]): { entries: LedgerEntry[]; duplicates: number } {
  const seen = new Set<string>();
  const out: LedgerEntry[] = [];
  let duplicates = 0;
  for (const e of entries) {
    if (!e || !e.idempotencyKey) continue;
    if (seen.has(e.idempotencyKey)) { duplicates++; continue; }
    seen.add(e.idempotencyKey);
    out.push(e);
  }
  return { entries: out, duplicates };
}

export function deriveWallet(rawEntries: LedgerEntry[], uid?: string): Wallet {
  const { entries } = dedupeEntries(rawEntries);
  let estimated = 0, pending = 0, confirmed = 0, reserve = 0, release = 0, paid = 0;
  for (const e of entries) {
    if (uid && e.uid !== uid) continue;
    if (e.status === 'voided' || !Number.isInteger(e.amountMinor)) continue;
    switch (e.type) {
      case 'earning':
      case 'adjustment':
        if (e.status === 'estimated') estimated += e.amountMinor;
        else if (e.status === 'pending') pending += e.amountMinor;
        else if (e.status === 'confirmed') confirmed += e.amountMinor;
        break;
      case 'payout_reserve': if (e.status === 'confirmed') reserve += Math.abs(e.amountMinor); break;
      case 'payout_release': if (e.status === 'confirmed') release += Math.abs(e.amountMinor); break;
      case 'payout_paid': if (e.status === 'confirmed') paid += Math.abs(e.amountMinor); break;
    }
  }
  const reserved = Math.max(0, reserve - release - paid);
  const available = Math.max(0, confirmed - reserved - paid);
  return { estimatedMinor: estimated, pendingMinor: pending, confirmedMinor: confirmed, reservedMinor: reserved, paidMinor: paid, availableMinor: available };
}

/** Only estimated/pending/confirmed earnings from an ACTIVE source (or an admin adjustment) may be created. */
export function validateNewEarning(cfg: RevenueSourcesConfig, p: { type: 'earning' | 'adjustment'; sourceKey?: RevenueSourceKey; amountMinor: number; reason?: string }): string[] {
  const errs: string[] = [];
  if (!Number.isInteger(p.amountMinor)) errs.push('Amount must be a whole number of minor units.');
  if (p.type === 'earning') {
    if (!p.sourceKey) errs.push('An earning needs a revenue source.');
    else if (!isSourceActive(cfg, p.sourceKey)) errs.push(`Revenue source "${p.sourceKey}" is not active, so it cannot produce earnings.`);
    if (Number.isInteger(p.amountMinor) && p.amountMinor <= 0) errs.push('An earning must be greater than zero.');
  } else {
    if (!p.reason || p.reason.trim().length < 5) errs.push('An adjustment needs a written reason (5+ characters).');
    if (p.amountMinor === 0) errs.push('An adjustment cannot be zero.');
  }
  return errs;
}

// ---------------------------------------------------------------------------------------------
// Withdrawals
// ---------------------------------------------------------------------------------------------

export type PayoutStatus = 'requested' | 'approved' | 'processing' | 'paid' | 'rejected' | 'failed' | 'cancelled';

const TRANSITIONS: Record<PayoutStatus, PayoutStatus[]> = {
  requested: ['approved', 'rejected', 'cancelled'],
  approved: ['processing', 'rejected', 'cancelled'],
  processing: ['paid', 'failed'],
  failed: ['processing', 'rejected'],
  paid: [], rejected: [], cancelled: [],
};

export function canTransition(from: PayoutStatus, to: PayoutStatus): boolean {
  return TRANSITIONS[from]?.includes(to) === true;
}

export interface PayoutRequestInput {
  wallet: Wallet;
  amountMinor: number;
  /** Admin-configured minimum. <= 0 means NOT CONFIGURED and blocks withdrawals. */
  minPayoutMinor: number;
  method: string;
  enabledMethods: string[];
  hasVerifiedPayoutProfile: boolean;
  openRequestCount: number;
}

export function validatePayoutRequest(i: PayoutRequestInput): string[] {
  const errs: string[] = [];
  if (!(i.minPayoutMinor > 0)) errs.push('Withdrawals are not configured yet (no minimum payout set by an administrator).');
  if (!Array.isArray(i.enabledMethods) || i.enabledMethods.length === 0) errs.push('No payout method has been enabled by an administrator.');
  else if (!i.enabledMethods.includes(i.method)) errs.push('This payout method is not enabled.');
  if (!Number.isInteger(i.amountMinor) || i.amountMinor <= 0) errs.push('Enter a valid amount.');
  else {
    if (i.minPayoutMinor > 0 && i.amountMinor < i.minPayoutMinor) errs.push('Amount is below the minimum payout.');
    if (i.amountMinor > i.wallet.availableMinor) errs.push('Amount is more than your available balance.');
  }
  if (!i.hasVerifiedPayoutProfile) errs.push('Save and verify a payout profile first.');
  if (i.openRequestCount > 0) errs.push('You already have an open withdrawal request.');
  return errs;
}

/** Ledger entries a payout event must append. Keys make every event idempotent. */
export function entriesForPayoutEvent(p: { uid: string; payoutId: string; amountMinor: number; from: PayoutStatus | null; to: PayoutStatus }): LedgerEntry[] {
  const base = { uid: p.uid, amountMinor: Math.abs(p.amountMinor), status: 'confirmed' as const, refId: p.payoutId };
  if (p.from === null && p.to === 'requested') return [{ ...base, id: `${p.payoutId}:reserve`, type: 'payout_reserve', idempotencyKey: `payout:${p.payoutId}:reserve` }];
  if (p.to === 'paid') return [{ ...base, id: `${p.payoutId}:paid`, type: 'payout_paid', idempotencyKey: `payout:${p.payoutId}:paid` }];
  if (p.to === 'rejected' || p.to === 'cancelled') return [{ ...base, id: `${p.payoutId}:release`, type: 'payout_release', idempotencyKey: `payout:${p.payoutId}:release` }];
  return []; // approved / processing / failed do not move money
}

export interface LedgerCheck { ok: boolean; problems: string[]; wallet: Wallet }

/** Reconciliation invariants over one creator's ledger. */
export function reconcile(entries: LedgerEntry[], uid: string): LedgerCheck {
  const { entries: e, duplicates } = dedupeEntries(entries.filter((x) => x.uid === uid));
  const w = deriveWallet(e, uid);
  const problems: string[] = [];
  if (duplicates > 0) problems.push(`${duplicates} duplicate idempotency key(s) ignored.`);
  let reserve = 0, release = 0, paid = 0, confirmed = 0;
  for (const x of e) {
    if (x.status !== 'confirmed') continue;
    if (x.type === 'payout_reserve') reserve += x.amountMinor;
    if (x.type === 'payout_release') release += x.amountMinor;
    if (x.type === 'payout_paid') paid += x.amountMinor;
    if (x.type === 'earning' || x.type === 'adjustment') confirmed += x.amountMinor;
  }
  if (release + paid > reserve) problems.push('More money released/paid than was ever reserved.');
  if (reserve + 0 > confirmed + release) problems.push('Reserved more than the confirmed balance.');
  if (confirmed < 0) problems.push('Confirmed balance is negative.');
  return { ok: problems.length === 0, problems, wallet: w };
}
