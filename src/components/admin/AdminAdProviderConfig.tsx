import React, { useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { AdminCard } from '@/src/components/admin/AdminShared';

interface Props {
  canManage: boolean;
  onWriteAudit: (action: string, targetType: string, targetId: string, summary: string) => Promise<void>;
  onNotifyAction: (msg: string) => void;
  onErrorAction: (msg: string) => void;
}

interface ProviderConfig {
  providerName: string;
  status: 'not_configured' | 'pending_approval' | 'approved_not_integrated';
  publisherId: string;
  feedPlacementId: string;
  videoPlacementId: string;
  notes: string;
}

const EMPTY: ProviderConfig = {
  providerName: '',
  status: 'not_configured',
  publisherId: '',
  feedPlacementId: '',
  videoPlacementId: '',
  notes: '',
};

const STATUS_LABEL: Record<ProviderConfig['status'], string> = {
  not_configured: 'Not configured',
  pending_approval: 'Waiting for provider approval',
  approved_not_integrated: 'Approved (integration code not installed)',
};

/**
 * Stores the IDs of a future external ad network (document `adminSettings/adProviders`).
 * IMPORTANT: this only RECORDS configuration. No external ad network is integrated, nothing here serves ads,
 * and no secret may be entered. Admin-controlled Sponsored campaigns remain the only live ad source.
 */
export function AdminAdProviderConfig({ canManage, onWriteAudit, onNotifyAction, onErrorAction }: Props) {
  const [cfg, setCfg] = useState<ProviderConfig>(EMPTY);
  const [lastSaved, setLastSaved] = useState<string>('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getDoc(doc(db, 'adminSettings', 'adProviders'))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const d = snap.data() as any;
        setCfg({
          providerName: String(d.providerName || ''),
          status: ['pending_approval', 'approved_not_integrated'].includes(d.status) ? d.status : 'not_configured',
          publisherId: String(d.publisherId || ''),
          feedPlacementId: String(d.feedPlacementId || ''),
          videoPlacementId: String(d.videoPlacementId || ''),
          notes: String(d.notes || ''),
        });
        const t = d.updatedAt?.toDate ? d.updatedAt.toDate().toLocaleString() : '';
        setLastSaved(t);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const looksLikeSecret = (v: string) => /secret|private|token|password|api[_-]?key/i.test(v) || v.length > 120;

  const save = async () => {
    if ([cfg.publisherId, cfg.feedPlacementId, cfg.videoPlacementId].some(looksLikeSecret)) {
      onErrorAction('Only public IDs may be stored here. Never enter secrets, tokens or private keys.');
      return;
    }
    setSaving(true);
    try {
      await setDoc(doc(db, 'adminSettings', 'adProviders'), {
        providerName: cfg.providerName.trim().slice(0, 80),
        status: cfg.status,
        publisherId: cfg.publisherId.trim().slice(0, 120),
        feedPlacementId: cfg.feedPlacementId.trim().slice(0, 120),
        videoPlacementId: cfg.videoPlacementId.trim().slice(0, 120),
        notes: cfg.notes.trim().slice(0, 500),
        updatedAt: serverTimestamp(),
      });
      await onWriteAudit('update_ad_provider_config', 'adminSettings', 'adProviders', 'Updated external ad provider configuration (record only; no provider is active)');
      setLastSaved(new Date().toLocaleString());
      onNotifyAction('Ad provider details saved. No external ads are being served.');
    } catch (err: any) {
      onErrorAction(err?.code === 'permission-denied' ? 'Permission denied: only full admins can change this.' : 'Could not save ad provider details.');
    } finally {
      setSaving(false);
    }
  };

  const input =
    'w-full h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 px-3 disabled:opacity-60';

  return (
    <AdminCard className="p-5 space-y-3 text-xs">
      <div>
        <h3 className="font-display font-bold text-base">External Ad Provider (prepared, not active)</h3>
        <p className="text-neutral-500">
          Record the public IDs for a future ad network. No network is integrated and nothing here delivers ads. Enable one only after the
          provider has approved BANA and you have checked its documentation and content policy for user-generated video.
          Never enter secrets or private keys.
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block mb-1 font-medium">Provider name</label>
          <input className={input} disabled={!canManage} value={cfg.providerName} onChange={(e) => setCfg((c) => ({ ...c, providerName: e.target.value }))} />
        </div>
        <div>
          <label className="block mb-1 font-medium">Status</label>
          <select className={input} disabled={!canManage} value={cfg.status} onChange={(e) => setCfg((c) => ({ ...c, status: e.target.value as ProviderConfig['status'] }))}>
            {(Object.keys(STATUS_LABEL) as ProviderConfig['status'][]).map((k) => (
              <option key={k} value={k}>
                {STATUS_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block mb-1 font-medium">Publisher ID (public)</label>
          <input className={input} disabled={!canManage} value={cfg.publisherId} onChange={(e) => setCfg((c) => ({ ...c, publisherId: e.target.value }))} />
        </div>
        <div>
          <label className="block mb-1 font-medium">Feed ad placement ID</label>
          <input className={input} disabled={!canManage} value={cfg.feedPlacementId} onChange={(e) => setCfg((c) => ({ ...c, feedPlacementId: e.target.value }))} />
        </div>
        <div>
          <label className="block mb-1 font-medium">Video ad placement ID</label>
          <input className={input} disabled={!canManage} value={cfg.videoPlacementId} onChange={(e) => setCfg((c) => ({ ...c, videoPlacementId: e.target.value }))} />
        </div>
        <div>
          <label className="block mb-1 font-medium">Notes</label>
          <input className={input} disabled={!canManage} value={cfg.notes} onChange={(e) => setCfg((c) => ({ ...c, notes: e.target.value }))} />
        </div>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-neutral-500">
          Live delivery: <strong>Admin Sponsored campaigns only</strong>
          {lastSaved ? ` · last saved ${lastSaved}` : ''}
        </span>
        {canManage && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="px-4 py-2 rounded-xl bg-brand-solid hover:bg-brand-solid-hover text-white font-semibold disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Provider Details'}
          </button>
        )}
      </div>
    </AdminCard>
  );
}
