import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { AdminCard } from '@/src/components/admin/AdminShared';
import { fetchStorageProviders } from '@/src/lib/storage/storageManager';
import { writeBackupAudit } from '@/src/lib/storage/backupEngine';
import {
  CLOUDINARY_SETTINGS_DOC,
  normalizeCloudinarySettings,
  validateCloudinarySettings,
} from '@/src/lib/cloudinary/settings';
import {
  DEFAULT_MEDIA_ROUTING,
  MEDIA_ROUTING_DOC,
  ROUTE_PROVIDERS,
  ROUTE_TYPES,
  invalidateMediaRoutingCache,
  normalizeMediaRouting,
  validateMediaRouting,
  type MediaRoutingConfig,
  type RouteProviderId,
  type RouteRule,
  type RouteType,
} from '@/src/lib/mediaRouting';
import type { StorageProviderConfig } from '@/src/types/storage';

interface Props {
  currentUid: string;
  currentEmail: string;
  canManage: boolean;
  onNotifyAction: (msg: string) => void;
  onErrorAction: (msg: string) => void;
}

type Health = { label: string; ready: boolean; detail: string };

interface FallbackEvent {
  id: string;
  routeType?: string;
  primaryProvider?: string;
  fallbackFrom?: string;
  fallbackReason?: string;
  createdAt?: any;
}

const SELECT =
  'w-full h-9 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 px-2 text-xs disabled:opacity-60';

export function AdminMediaRouting({ currentUid, currentEmail, canManage, onNotifyAction, onErrorAction }: Props) {
  const [cfg, setCfg] = useState<MediaRoutingConfig>(DEFAULT_MEDIA_ROUTING);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [providers, setProviders] = useState<StorageProviderConfig[]>([]);
  const [cloudinaryHealth, setCloudinaryHealth] = useState<Health>({ label: 'Checking...', ready: false, detail: '' });
  const [events, setEvents] = useState<FallbackEvent[] | null>(null);
  const [audioFormats, setAudioFormats] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(db, MEDIA_ROUTING_DOC.collection, MEDIA_ROUTING_DOC.id));
        if (!cancelled && snap.exists()) {
          const c = normalizeMediaRouting(snap.data());
          setCfg(c);
          setAudioFormats(c.audio.formats.join(', '));
        }
      } catch {
        // keep defaults; the page still works read-only
      } finally {
        if (!cancelled) setLoaded(true);
      }
      try {
        const list = await fetchStorageProviders(true);
        if (!cancelled) setProviders(list);
      } catch {
        // provider list unavailable
      }
      try {
        const cs = await getDoc(doc(db, CLOUDINARY_SETTINGS_DOC.collection, CLOUDINARY_SETTINGS_DOC.id));
        const s = normalizeCloudinarySettings(cs.exists() ? cs.data() : {});
        const problems = validateCloudinarySettings(s);
        if (!cancelled) {
          setCloudinaryHealth(
            s.enabled && problems.length === 0
              ? { label: 'Configured & enabled', ready: true, detail: 'Run "Test connection" in the Cloudinary tab to confirm.' }
              : { label: 'Not configured', ready: false, detail: s.enabled ? problems[0] : 'Switched off or not set up in the Cloudinary tab.' }
          );
        }
      } catch {
        if (!cancelled) setCloudinaryHealth({ label: 'Unknown', ready: false, detail: 'Could not read the Cloudinary settings.' });
      }
      try {
        const ev = await getDocs(query(collection(db, 'mediaAssets'), where('fallbackUsed', '==', true), limit(20)));
        if (!cancelled) setEvents(ev.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
      } catch {
        if (!cancelled) setEvents([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const health = (id: RouteProviderId): Health => {
    if (id === 'cloudinary') return cloudinaryHealth;
    if (id === 'mux') return { label: 'Not integrated', ready: false, detail: 'Needs a secure backend. See the Mux note below.' };
    const p = providers.find((x) => x.providerId === id);
    if (!p) return { label: 'Not configured', ready: false, detail: 'Set it up in the Storage Providers tab.' };
    if (!p.enabled) return { label: 'Disabled', ready: false, detail: 'Enable it in the Storage Providers tab.' };
    if (p.requiresBilling && !p.billingApproved) return { label: 'Billing not approved', ready: false, detail: 'Paid provider: approve billing first.' };
    if (p.connectionStatus === 'connected') return { label: 'Connected', ready: true, detail: p.lastTestMessage || 'Last test passed.' };
    if (p.connectionStatus === 'error') return { label: 'Error', ready: false, detail: p.lastTestMessage || 'Last test failed.' };
    if (p.connectionStatus === 'configured') return { label: 'Configured, not tested', ready: true, detail: 'Run "Test connection" in the Storage Providers tab.' };
    return { label: 'Not configured', ready: false, detail: 'Set it up in the Storage Providers tab.' };
  };

  const errors = useMemo(() => {
    const list = validateMediaRouting(cfg);
    for (const t of ROUTE_TYPES) {
      const r = cfg.routes[t.id];
      if (r.enabled && r.primary && r.primary !== 'mux' && !health(r.primary).ready) {
        list.push(`${t.label}: ${ROUTE_PROVIDERS.find((p) => p.id === r.primary)?.label} is not ready (${health(r.primary).label}). Configure and test it first, otherwise uploads of this type would fail.`);
      }
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, providers, cloudinaryHealth]);

  const setRule = (type: RouteType, patch: Partial<RouteRule>) =>
    setCfg((c) => {
      const next: RouteRule = { ...c.routes[type], ...patch };
      if (next.backup && next.backup === next.primary) next.backup = '';
      return { ...c, routes: { ...c.routes, [type]: next } };
    });

  const save = async () => {
    if (errors.length > 0) {
      onErrorAction(errors[0]);
      return;
    }
    setSaving(true);
    try {
      const formats = audioFormats.split(',').map((f) => f.trim()).filter(Boolean);
      const clean = normalizeMediaRouting({ ...cfg, audio: { ...cfg.audio, formats } });
      await setDoc(doc(db, MEDIA_ROUTING_DOC.collection, MEDIA_ROUTING_DOC.id), {
        ...clean,
        updatedBy: currentUid,
        updatedAt: serverTimestamp(),
      });
      invalidateMediaRoutingCache();
      setCfg(clean);
      await writeBackupAudit(currentUid, currentEmail, 'provider_configured', 'adminSettings', 'mediaRouting', 'Media Routing table updated', {
        autoFallback: clean.autoFallback,
        enabledRoutes: ROUTE_TYPES.filter((t) => clean.routes[t.id].enabled).length,
      }).catch(() => {});
      onNotifyAction('Media routing saved. New uploads use it within about a minute. Existing media is not moved.');
    } catch (err: any) {
      onErrorAction(err?.code === 'permission-denied' ? 'Permission denied: only full admins can change media routing.' : 'Could not save media routing.');
    } finally {
      setSaving(false);
    }
  };

  const providerOptionsFor = (type: RouteType, forBackup: boolean, exclude: string) =>
    ROUTE_PROVIDERS.filter((p) => (forBackup ? p.canBeBackup : p.primaryFor.includes(type)) && p.id !== exclude);

  return (
    <div className="space-y-4">
      <AdminCard className="p-5 space-y-3 text-xs">
        <div>
          <h2 className="font-display font-bold text-lg">Media Routing</h2>
          <p className="text-neutral-500">
            Choose which provider handles each media type. Every route is OFF by default, and then the existing upload system is used.
            Changing one media type never changes another, and existing media URLs are never rewritten or migrated.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left">
            <thead>
              <tr className="text-neutral-500 border-b border-neutral-200 dark:border-neutral-800">
                <th className="py-2 pr-2 font-semibold">Media type</th>
                <th className="py-2 pr-2 font-semibold">Route</th>
                <th className="py-2 pr-2 font-semibold">Primary provider</th>
                <th className="py-2 pr-2 font-semibold">Backup provider</th>
              </tr>
            </thead>
            <tbody>
              {ROUTE_TYPES.map((t) => {
                const r = cfg.routes[t.id];
                return (
                  <tr key={t.id} className="border-b border-neutral-100 dark:border-neutral-900 align-middle">
                    <td className="py-2 pr-2 font-medium">{t.label}</td>
                    <td className="py-2 pr-2">
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          role="switch"
                          disabled={!canManage || !loaded}
                          checked={r.enabled}
                          onChange={(e) => setRule(t.id, { enabled: e.target.checked })}
                          aria-label={`${t.label} routing`}
                        />
                        {r.enabled ? 'On' : 'Off'}
                      </label>
                    </td>
                    <td className="py-2 pr-2">
                      <select
                        className={SELECT}
                        disabled={!canManage || !r.enabled}
                        value={r.primary}
                        onChange={(e) => setRule(t.id, { primary: e.target.value as RouteProviderId | '' })}
                      >
                        <option value="">Choose...</option>
                        {providerOptionsFor(t.id, false, '').map((p) => (
                          <option key={p.id} value={p.id} disabled={p.integration !== 'integrated'}>
                            {p.label}
                            {p.integration !== 'integrated' ? ' (not integrated)' : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pr-2">
                      <select
                        className={SELECT}
                        disabled={!canManage || !r.enabled}
                        value={r.backup}
                        onChange={(e) => setRule(t.id, { backup: e.target.value as RouteProviderId | '' })}
                      >
                        <option value="">None</option>
                        {providerOptionsFor(t.id, true, r.primary).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <label className="flex items-start gap-2 p-3 rounded-xl border border-neutral-200 dark:border-neutral-800">
          <input
            type="checkbox"
            role="switch"
            disabled={!canManage}
            checked={cfg.autoFallback}
            onChange={(e) => setCfg((c) => ({ ...c, autoFallback: e.target.checked }))}
            className="mt-0.5"
          />
          <span>
            <span className="font-semibold">Auto-fallback to the backup provider</span>
            <span className="block text-neutral-500">
              If the primary upload fails for a temporary reason (network, server), the same file is uploaded once to the backup provider after
              checking that it can accept it. Wrong credentials, permission errors and missing configuration are never retried blindly. If the
              backup fails too, the user sees "Upload failed". Fallback uploads are listed below.
            </span>
          </span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block mb-1 font-medium">Audio / voice: maximum file size (MB, 0 = no extra limit)</label>
            <input
              type="number"
              min={0}
              max={1024}
              disabled={!canManage}
              value={cfg.audio.maxSizeMB}
              onChange={(e) => setCfg((c) => ({ ...c, audio: { ...c.audio, maxSizeMB: Math.max(0, Math.min(1024, Number(e.target.value) || 0)) } }))}
              className="w-full h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 px-3"
            />
          </div>
          <div>
            <label className="block mb-1 font-medium">Audio / voice: allowed formats (empty = no extra limit)</label>
            <input
              type="text"
              disabled={!canManage}
              value={audioFormats}
              onChange={(e) => setAudioFormats(e.target.value)}
              placeholder="webm, mp4, mpeg, ogg, wav"
              className="w-full h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 px-3"
            />
          </div>
        </div>

        {errors.length > 0 && (
          <ul className="space-y-1 text-red-600" role="alert">
            {errors.map((e) => (
              <li key={e}>• {e}</li>
            ))}
          </ul>
        )}

        {canManage && (
          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving || errors.length > 0}
              onClick={() => void save()}
              className="px-4 py-2 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 font-semibold disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Media Routing'}
            </button>
          </div>
        )}
      </AdminCard>

      <AdminCard className="p-5 space-y-3 text-xs">
        <h3 className="font-display font-bold text-base">Provider health</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {ROUTE_PROVIDERS.map((p) => {
            const h = health(p.id);
            return (
              <div key={p.id} className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{p.label}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                      h.ready ? 'border-neutral-950 dark:border-white' : 'border-neutral-300 dark:border-neutral-700 text-neutral-500'
                    }`}
                  >
                    {h.label}
                  </span>
                </div>
                <p className="text-neutral-500">{p.note}</p>
                {h.detail && <p className="text-neutral-500">{h.detail}</p>}
              </div>
            );
          })}
        </div>
        <p className="text-neutral-500">
          Connection tests, credentials and enable/disable are in the Cloudinary and Storage Providers tabs. Storage and quota use is in the Usage &amp; Quota
          tab: those numbers are entered or estimated inside BANA, not read live from the providers.
        </p>
      </AdminCard>

      <AdminCard className="p-5 space-y-2 text-xs">
        <h3 className="font-display font-bold text-base">Mux (prepared, not integrated)</h3>
        <p className="text-neutral-500">
          Mux needs a secure backend before it can be used: its token ID and secret must live only in a backend (Render or a Worker), which creates direct-upload
          URLs, verifies webhooks and returns the real playback ID. A browser on GitHub Pages must never hold those secrets, and playback URLs must come from Mux, not
          be guessed. Until that backend exists Mux cannot be selected above. Reels and long videos can use Cloudflare R2 or another storage provider in the meantime.
        </p>
      </AdminCard>

      <AdminCard className="p-5 space-y-2 text-xs">
        <h3 className="font-display font-bold text-base">Fallback events</h3>
        {events === null && <p className="text-neutral-500">Loading...</p>}
        {events && events.length === 0 && <p className="text-neutral-500">No fallback uploads recorded.</p>}
        {events?.map((e) => (
          <div key={e.id} className="p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800">
            <p className="font-medium">
              {e.routeType || 'media'}: {e.fallbackFrom || '?'} → {e.primaryProvider || '?'}
            </p>
            <p className="text-neutral-500 break-words">{e.fallbackReason || ''}</p>
          </div>
        ))}
      </AdminCard>
    </div>
  );
}
