import React, { useCallback, useEffect, useState } from 'react';
import { collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { Activity, AlertTriangle, CheckCircle2, Loader2, MinusCircle, PlayCircle, XCircle } from 'lucide-react';
import { db } from '@/src/firebase';
import { auth } from '@/src/firebase';
import { buildStorageAdapter, resolveActivePrimaryAndBackup } from '@/src/lib/storage/storageManager';
import { resolveBrokerBaseUrl } from '@/src/lib/storage/adapters/workerBrokerAdapter';
import { CLOUDINARY_SETTINGS_DOC, normalizeCloudinarySettings, validateCloudinarySettings } from '@/src/lib/cloudinary/settings';
import { VIDEO_MAX_DURATION_SECONDS, VIDEO_MAX_SIZE_BYTES } from '@/src/lib/videoUtils';

type CheckStatus = 'ok' | 'warn' | 'fail' | 'skip';

interface DiagCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  code?: string;
  action?: string;
}

interface DiagReport {
  at: string;
  checks: DiagCheck[];
  stats: { sampled: number; ready: number; inProgress: number; failed: number; lastError?: string; lastErrorCategory?: string; lastErrorAt?: string; lastErrorAssetId?: string } | null;
}

const STORAGE_KEY = 'bana.admin.videoDiagnostics.v1';

/** Never show secrets or signed links, even by accident. */
function safe(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, '[link]')
    .replace(/\b(key|token|secret|signature|password|authorization)\s*[=:]\s*\S+/gi, '$1=[hidden]')
    .replace(/[A-Za-z0-9_\-]{32,}/g, '[hidden]')
    .slice(0, 200);
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return await Promise.race([
    p,
    new Promise<T>((_, rej) => window.setTimeout(() => rej(new Error('timeout')), ms)),
  ]);
}

const ICON: Record<CheckStatus, React.ReactNode> = {
  ok: <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />,
  warn: <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />,
  fail: <XCircle className="w-4 h-4 text-red-600 shrink-0" />,
  skip: <MinusCircle className="w-4 h-4 text-neutral-400 shrink-0" />,
};

export function AdminVideoDiagnostics({ canManage }: { canManage: boolean }) {
  const [report, setReport] = useState<DiagReport | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) setReport(JSON.parse(raw) as DiagReport);
    } catch {
      /* ignore */
    }
  }, []);

  const run = useCallback(async () => {
    setRunning(true);
    const checks: DiagCheck[] = [];
    const push = (c: DiagCheck) => checks.push(c);

    // 1. Authentication & admin permission
    const user = auth.currentUser;
    push(
      user
        ? { id: 'auth', label: 'Authentication', status: user.emailVerified ? 'ok' : 'warn', detail: user.emailVerified ? 'Signed in with a verified email.' : 'Signed in, but the email is not verified (uploads need a verified email).', code: user.emailVerified ? undefined : 'AUTH_002' }
        : { id: 'auth', label: 'Authentication', status: 'fail', detail: 'Not signed in.', code: 'AUTH_001', action: 'Sign in again.' }
    );
    push({
      id: 'perm',
      label: 'Admin storage permission',
      status: canManage ? 'ok' : 'warn',
      detail: canManage ? 'Your role can manage storage.' : 'Your role is read-only for storage settings.',
    });

    // 2. Active provider configuration
    let primaryLabel = '';
    let brokerUrl = '';
    let adapterConfig: Parameters<typeof buildStorageAdapter>[0] | null = null;
    try {
      const { primary } = await withTimeout(resolveActivePrimaryAndBackup(), 10000);
      adapterConfig = primary;
      primaryLabel = primary.label;
      brokerUrl = resolveBrokerBaseUrl(primary);
      const blocked = primary.requiresBilling && !primary.billingApproved;
      push({
        id: 'provider',
        label: 'Active upload provider',
        status: !primary.enabled || blocked ? 'fail' : 'ok',
        detail: `${primary.label} — ${primary.enabled ? 'enabled' : 'disabled'}${blocked ? ', blocked: needs billing approval (not allowed on Spark)' : ''}.`,
        code: !primary.enabled || blocked ? 'UPL_PROV_001' : undefined,
        action: !primary.enabled || blocked ? 'Choose an enabled free provider in Storage Providers.' : undefined,
      });
    } catch (err) {
      push({ id: 'provider', label: 'Active upload provider', status: 'fail', detail: `Could not read storage provider settings (${safe(String((err as Error)?.message || err))}).`, code: 'DB_001', action: 'Check Firestore rules are deployed and you are signed in as an admin.' });
    }

    // 3. Media Broker configured?
    if (adapterConfig) {
      push(
        brokerUrl
          ? { id: 'broker', label: 'Media Broker (upload service) URL', status: 'ok', detail: 'A Media Broker URL is configured.' }
          : {
              id: 'broker',
              label: 'Media Broker (upload service) URL',
              status: 'fail',
              detail: 'No Media Broker URL is configured. Every upload is blocked until one exists — this is the most likely reason uploads fail.',
              code: 'UPL_CFG_001',
              action: 'Deploy workers/bana-media-broker (Cloudflare Worker), then set its URL in Storage Providers or as the GitHub variable VITE_MEDIA_BROKER_URL and re-run the Pages workflow.',
            }
      );
    }

    // 4. Broker reachable + CORS from this origin
    if (brokerUrl) {
      const started = performance.now();
      try {
        const res = await withTimeout(fetch(`${brokerUrl}/health`, { method: 'GET', cache: 'no-store' }), 8000);
        const ms = Math.round(performance.now() - started);
        push(
          res.ok
            ? { id: 'broker_health', label: 'Broker reachable from this site', status: 'ok', detail: `Responded in ${ms} ms (HTTP ${res.status}). CORS allows this origin.` }
            : { id: 'broker_health', label: 'Broker reachable from this site', status: 'warn', detail: `Reached the broker but it answered HTTP ${res.status}.`, code: `HTTP_${res.status}`, action: 'Check the Worker deployment logs.' }
        );
      } catch (err) {
        const timedOut = String((err as Error)?.message) === 'timeout';
        push({
          id: 'broker_health',
          label: 'Broker reachable from this site',
          status: 'fail',
          detail: timedOut
            ? 'The broker did not answer within 8 seconds.'
            : 'The browser could not read the broker response. This means the URL is wrong/unreachable OR the Worker\'s ALLOWED_ORIGINS does not include this site (a browser cannot tell these apart).',
          code: timedOut ? 'NET_003' : 'NET_002',
          action: `Confirm the Worker URL, and add ${window.location.origin} to ALLOWED_ORIGINS in workers/bana-media-broker/wrangler.toml.`,
        });
      }

      // 5. Provider connection test (existing adapter)
      if (adapterConfig) {
        try {
          const r = await withTimeout(buildStorageAdapter(adapterConfig).testConnection(), 15000);
          push({
            id: 'provider_test',
            label: 'Provider connection test',
            status: r.ok ? 'ok' : 'fail',
            detail: `${r.ok ? 'Connected' : 'Failed'} (${r.latencyMs} ms): ${safe(r.message || '')}`,
            code: r.ok ? undefined : 'UPL_PROV_002',
          });
        } catch (err) {
          push({ id: 'provider_test', label: 'Provider connection test', status: 'fail', detail: safe(String((err as Error)?.message || err)), code: 'UPL_PROV_002' });
        }
      }
    } else {
      push({ id: 'broker_health', label: 'Broker reachable from this site', status: 'skip', detail: 'Skipped: no broker URL.' });
      push({ id: 'provider_test', label: 'Provider connection test', status: 'skip', detail: 'Skipped: no broker URL.' });
    }

    // 6. API secret availability: cannot be read from the browser by design
    push({
      id: 'secret',
      label: 'Provider API secrets',
      status: 'skip',
      detail: 'Secrets live only on the Worker/backend and are never readable here. The provider connection test above proves they work.',
    });

    // 7. Limits
    push({
      id: 'limits',
      label: 'Upload limits',
      status: 'ok',
      detail: `Video max ${Math.round(VIDEO_MAX_SIZE_BYTES / (1024 * 1024))} MB, Reels max ${VIDEO_MAX_DURATION_SECONDS} s. Types: MP4, WebM, MOV.`,
    });

    // 8. Cloud Functions
    push({
      id: 'functions',
      label: 'Cloud Functions',
      status: 'skip',
      detail: `Flag VITE_ENABLE_CLOUD_FUNCTIONS = ${String(import.meta.env.VITE_ENABLE_CLOUD_FUNCTIONS ?? 'unset')}. On the free Spark plan functions are not deployed; the app uses rule-compliant fallbacks.`,
    });

    // 9. Cloudinary (optional path, controlled by toggles)
    try {
      const snap = await withTimeout(getDoc(doc(db, CLOUDINARY_SETTINGS_DOC.collection, CLOUDINARY_SETTINGS_DOC.id)), 8000);
      const c = normalizeCloudinarySettings(snap.exists() ? snap.data() : null);
      const on = Object.entries(c.toggles).filter(([, v]) => v).map(([k]) => k);
      const problems = validateCloudinarySettings(c);
      if (!c.enabled) {
        push({ id: 'cloudinary', label: 'Cloudinary', status: 'skip', detail: 'Not enabled. All uploads use the existing system.' });
      } else if (problems.length > 0) {
        push({ id: 'cloudinary', label: 'Cloudinary', status: 'fail', detail: `Enabled but misconfigured: ${problems.join(' ')}`, code: 'CLD_CFG_001', action: 'Fix Cloud name / preset in Storage & Recovery → Cloudinary, then press Test connection.' });
      } else {
        push({
          id: 'cloudinary',
          label: 'Cloudinary',
          status: on.length > 0 ? 'ok' : 'warn',
          detail: on.length > 0 ? `Enabled for: ${on.join(', ')}. Use "Test connection" in the Cloudinary tab to prove the preset works.` : 'Enabled, but no content type is switched on yet.',
        });
      }
    } catch {
      push({ id: 'cloudinary', label: 'Cloudinary', status: 'warn', detail: 'Could not read the Cloudinary settings.', code: 'DB_001' });
    }

    // 10. Real upload history from mediaAssets
    let stats: DiagReport['stats'] = null;
    try {
      const snap = await withTimeout(getDocs(query(collection(db, 'mediaAssets'), orderBy('createdAt', 'desc'), limit(200))), 12000);
      let ready = 0;
      let inProgress = 0;
      let failed = 0;
      let lastError: string | undefined;
      let lastErrorCategory: string | undefined;
      let lastErrorAt: string | undefined;
      let lastErrorAssetId: string | undefined;
      const now = Date.now();
      snap.docs.forEach((d) => {
        const a = d.data() as { lifecycleStatus?: string; errorMessage?: string; createdAt?: { toMillis?: () => number; toDate?: () => Date } };
        const markError = (category: string) => {
          if (lastErrorCategory) return;
          lastErrorCategory = category;
          lastErrorAssetId = d.id;
          lastErrorAt = a.createdAt?.toDate ? a.createdAt.toDate().toLocaleString() : undefined;
        };
        const st = a.lifecycleStatus;
        const age = a.createdAt?.toMillis ? now - a.createdAt.toMillis() : 0;
        if (st === 'upload_failed' || st === 'recovery_required') {
          failed++;
          if (!lastError && a.errorMessage) lastError = safe(a.errorMessage);
          markError(st === 'recovery_required' ? 'Recovery required' : 'Upload failed');
        } else if (st === 'uploading' && age > 15 * 60 * 1000) {
          failed++; // stuck for over 15 minutes
          if (!lastError) lastError = 'Upload never completed (stuck in "uploading").';
          markError('Stuck upload');
        } else if (st === 'uploading') {
          inProgress++;
        } else {
          ready++;
        }
      });
      stats = { sampled: snap.size, ready, inProgress, failed, lastError, lastErrorCategory, lastErrorAt, lastErrorAssetId };
      push({
        id: 'history',
        label: 'Recent upload history (last 200 assets)',
        status: failed > ready && snap.size > 0 ? 'fail' : failed > 0 ? 'warn' : 'ok',
        detail: `${ready} succeeded, ${failed} failed or stuck, ${inProgress} in progress.`,
      });
    } catch (err) {
      push({ id: 'history', label: 'Recent upload history', status: 'warn', detail: `Could not read upload history (${safe(String((err as Error)?.message || err))}).`, code: 'DB_001' });
    }

    const rep: DiagReport = { at: new Date().toISOString(), checks, stats };
    setReport(rep);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rep));
    } catch {
      /* ignore */
    }
    setRunning(false);
  }, [canManage]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Activity className="w-4 h-4" /> Video Upload Diagnostics
          </h3>
          <p className="text-[11px] text-neutral-500 mt-0.5">
            Runs real checks from your browser against the live configuration. Secrets are never shown.
            {report && ` Last run: ${new Date(report.at).toLocaleString()} (stored in this browser).`}
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={running}
          className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-neutral-950 text-white dark:bg-white dark:text-neutral-950 text-xs font-semibold disabled:opacity-60"
        >
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlayCircle className="w-4 h-4" />}
          {running ? 'Running checks...' : 'Run diagnostics'}
        </button>
      </div>

      {!report && !running && (
        <p className="text-xs text-neutral-500 px-1">No diagnostics have been run in this browser yet.</p>
      )}

      {report && (
        <>
          {report.stats && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              {[
                ['Successful', report.stats.ready],
                ['Failed / stuck', report.stats.failed],
                ['In progress', report.stats.inProgress],
                ['Sampled', report.stats.sampled],
              ].map(([k, v]) => (
                <div key={String(k)} className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3">
                  <p className="text-lg font-bold tabular-nums">{v}</p>
                  <p className="text-[11px] text-neutral-500">{k}</p>
                </div>
              ))}
            </div>
          )}
          {report.stats?.lastError && (
            <p className="text-[11px] rounded-lg bg-neutral-100 dark:bg-neutral-900 px-3 py-2">
              Last upload error: {report.stats.lastError}
              {report.stats.lastErrorCategory && <> · Category: {report.stats.lastErrorCategory}</>}
              {report.stats.lastErrorAt && <> · Upload time: {report.stats.lastErrorAt}</>}
              {report.stats.lastErrorAssetId && <> · Asset ID: {report.stats.lastErrorAssetId}</>}
            </p>
          )}
          <ul className="space-y-2">
            {report.checks.map((c) => (
              <li key={c.id} className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 flex items-start gap-2.5">
                {ICON[c.status]}
                <div className="min-w-0 text-xs space-y-0.5">
                  <p className="font-semibold">
                    {c.label}
                    {c.code && <span className="ml-2 font-mono text-[10px] text-neutral-500">{c.code}</span>}
                  </p>
                  <p className="text-neutral-600 dark:text-neutral-400 break-words">{c.detail}</p>
                  {c.action && <p className="text-neutral-800 dark:text-neutral-200">What to do: {c.action}</p>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
