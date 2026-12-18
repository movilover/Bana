import React, { useEffect, useState } from 'react';
import { fetchRevenueSources, saveRevenueSources, validateRevenueSources } from '@/src/lib/revenueSources';
import { REVENUE_SOURCE_LABELS, isSourceActive, type RevenueSourceKey, type RevenueSourcesConfig } from '@/src/lib/creatorLedger';

interface Props {
  currentUid: string;
  canEdit: boolean;
  onWriteAudit: (action: string, targetType: string, targetId: string, summary: string) => Promise<void>;
  onNotifyAction: (msg: string) => void;
  onErrorAction: (msg: string) => void;
}

const input = 'h-9 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 px-3 text-xs';

export function AdminRevenueSourcesPanel({ currentUid, canEdit, onWriteAudit, onNotifyAction, onErrorAction }: Props) {
  const [cfg, setCfg] = useState<RevenueSourcesConfig | null>(null);
  const [pctText, setPctText] = useState<Record<string, string>>({});
  const [version, setVersion] = useState(0);
  const [loadError, setLoadError] = useState<string | undefined>();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const r = await fetchRevenueSources();
    setCfg(r.config);
    setVersion(r.version);
    setLoadError(r.error);
    const t: Record<string, string> = {};
    (Object.keys(r.config) as RevenueSourceKey[]).forEach((k) => { t[k] = r.config[k].creatorSharePct === null ? '' : String(r.config[k].creatorSharePct); });
    setPctText(t);
  };
  useEffect(() => { void load(); }, []);

  if (!cfg) return <div className="text-xs text-neutral-500 p-4">Loading revenue sources…</div>;

  const update = (k: RevenueSourceKey, patch: Partial<RevenueSourcesConfig[RevenueSourceKey]>) => setCfg({ ...cfg, [k]: { ...cfg[k], ...patch } });
  const candidate: RevenueSourcesConfig = { ...cfg };
  (Object.keys(candidate) as RevenueSourceKey[]).forEach((k) => {
    const raw = (pctText[k] ?? '').trim();
    candidate[k] = { ...cfg[k], creatorSharePct: raw === '' ? null : Number(raw) };
  });
  const problems = validateRevenueSources(candidate);

  const save = async () => {
    setSaving(true);
    try {
      const v = await saveRevenueSources({ next: candidate, expectedVersion: version, adminUid: currentUid, reason });
      await onWriteAudit('revenue_sources_updated', 'revenueSources', 'current', `Revenue sources saved as v${v}: ${reason.trim()}`);
      onNotifyAction(`Revenue sources saved (v${v}).`);
      setReason('');
      await load();
    } catch (e: any) {
      onErrorAction(String(e?.message || e || 'Could not save.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-4 text-xs">
      <div>
        <h2 className="font-display font-bold text-lg">Revenue Sources</h2>
        <p className="text-neutral-500 max-w-2xl">
          Creators can earn only from a source that is switched on here with a percentage, a currency, and your confirmation that real money
          funds it. Everything starts OFF. Enabling a source does not create revenue by itself; earnings still require real, recorded revenue events.
        </p>
        {loadError && <p className="text-rose-600 mt-1">Could not load saved settings ({loadError}). All sources are treated as OFF.</p>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr className="text-neutral-500"><th className="py-2 pr-3">On</th><th className="pr-3">Source</th><th className="pr-3">Creator %</th><th className="pr-3">Currency</th><th className="pr-3">Funding confirmed</th><th>Status</th></tr></thead>
          <tbody>
            {(Object.keys(cfg) as RevenueSourceKey[]).map((k) => (
              <tr key={k} className="border-t border-neutral-100 dark:border-neutral-800">
                <td className="py-2 pr-3"><input type="checkbox" aria-label={`Enable ${REVENUE_SOURCE_LABELS[k]}`} disabled={!canEdit} checked={cfg[k].enabled} onChange={(e) => update(k, { enabled: e.target.checked })} /></td>
                <td className="pr-3 font-semibold">{REVENUE_SOURCE_LABELS[k]}</td>
                <td className="pr-3"><input className={`${input} w-20`} inputMode="decimal" disabled={!canEdit} value={pctText[k] ?? ''} onChange={(e) => setPctText({ ...pctText, [k]: e.target.value })} /></td>
                <td className="pr-3"><input className={`${input} w-20 uppercase`} maxLength={5} disabled={!canEdit} value={cfg[k].currency ?? ''} onChange={(e) => update(k, { currency: e.target.value.toUpperCase() || null })} /></td>
                <td className="pr-3"><input type="checkbox" disabled={!canEdit} checked={cfg[k].fundingConfirmed} onChange={(e) => update(k, { fundingConfirmed: e.target.checked })} /></td>
                <td>{isSourceActive(candidate, k) ? <span className="text-emerald-600 font-semibold">Active</span> : <span className="text-neutral-500">Off / incomplete</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {problems.length > 0 && <ul className="list-disc pl-5 text-rose-600" role="alert">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
      {canEdit ? (
        <div className="flex flex-col sm:flex-row gap-2">
          <input className={`${input} flex-1`} placeholder="Reason for this change (required, saved in history)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button type="button" disabled={saving || problems.length > 0 || reason.trim().length < 3 || !!loadError} onClick={save} className="px-4 py-2 rounded-lg bg-brand-solid text-white font-semibold disabled:opacity-50">
            {saving ? 'Saving…' : 'Save revenue sources'}
          </button>
        </div>
      ) : <p className="text-neutral-500">Only Finance / Super Admins can change revenue sources.</p>}
    </div>
  );
}
