import React, { useCallback, useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AlertTriangle, CheckCircle2, Cloud, Loader2, Save, XCircle, Zap } from 'lucide-react';
import { auth, db } from '@/src/firebase';
import {
  CLOUDINARY_PURPOSES,
  CLOUDINARY_SETTINGS_DOC,
  DEFAULT_CLOUDINARY_SETTINGS,
  normalizeCloudinarySettings,
  validateCloudinarySettings,
  type CloudinaryPurpose,
  type CloudinarySettings,
} from '@/src/lib/cloudinary/settings';
import { CloudinaryUploadError, uploadToCloudinary } from '@/src/lib/cloudinary/upload';

// 1x1 transparent PNG used only for the connection test.
const TEST_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const TEST_KEY = 'bana.admin.cloudinaryTest.v1';

function testFile(): File {
  const bin = atob(TEST_PNG_BASE64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], 'bana_connection_test.png', { type: 'image/png' });
}

type Msg = { kind: 'ok' | 'error' | 'info'; text: string } | null;

export function AdminCloudinarySettings({ canManage }: { canManage: boolean }) {
  const [settings, setSettings] = useState<CloudinarySettings>(DEFAULT_CLOUDINARY_SETTINGS);
  const [saved, setSaved] = useState<CloudinarySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [lastTest, setLastTest] = useState<{ at: string; ok: boolean; text: string } | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(TEST_KEY);
      if (raw) setLastTest(JSON.parse(raw));
    } catch {
      /* ignore */
    }
    (async () => {
      try {
        const snap = await getDoc(doc(db, CLOUDINARY_SETTINGS_DOC.collection, CLOUDINARY_SETTINGS_DOC.id));
        const s = snap.exists() ? normalizeCloudinarySettings(snap.data()) : DEFAULT_CLOUDINARY_SETTINGS;
        setSettings(s);
        setSaved(s);
      } catch {
        setMsg({ kind: 'error', text: 'Could not read the saved Cloudinary settings. Check your connection and admin permission.' });
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const errors = validateCloudinarySettings(settings);
  const dirty = JSON.stringify(settings) !== JSON.stringify(saved);

  const save = useCallback(async () => {
    setMsg(null);
    if (settings.enabled && errors.length > 0) {
      setMsg({ kind: 'error', text: errors.join(' ') });
      return;
    }
    setSaving(true);
    try {
      await setDoc(doc(db, CLOUDINARY_SETTINGS_DOC.collection, CLOUDINARY_SETTINGS_DOC.id), {
        providerId: 'cloudinary_settings',
        enabled: settings.enabled,
        cloudName: settings.cloudName.trim(),
        uploadPreset: settings.uploadPreset.trim(),
        apiBase: settings.apiBase.trim(),
        toggles: settings.toggles,
        updatedAt: serverTimestamp(),
        updatedBy: auth.currentUser?.uid || '',
      });
      // Success is shown only after the saved document is read back from the server and matches.
      const back = await getDoc(doc(db, CLOUDINARY_SETTINGS_DOC.collection, CLOUDINARY_SETTINGS_DOC.id));
      const stored = normalizeCloudinarySettings(back.data());
      if (JSON.stringify(stored) !== JSON.stringify(normalizeCloudinarySettings(settings))) {
        throw new Error('The saved values did not match what was written.');
      }
      setSaved(stored);
      setSettings(stored);
      setMsg({ kind: 'ok', text: 'Saved and verified. New uploads pick this up within about a minute.' });
    } catch (err) {
      const code = String((err as { code?: string })?.code || '');
      setMsg({
        kind: 'error',
        text: code.includes('permission')
          ? 'Not saved: the server refused the write (needs a full admin and a verified email).'
          : `Not saved: ${String((err as Error)?.message || 'unknown error').slice(0, 160)}`,
      });
    } finally {
      setSaving(false);
    }
  }, [settings, errors]);

  const runTest = useCallback(async () => {
    setMsg(null);
    if (errors.length > 0) {
      setMsg({ kind: 'error', text: errors.join(' ') });
      return;
    }
    setTesting(true);
    let result: { at: string; ok: boolean; text: string };
    try {
      const r = await uploadToCloudinary(settings, testFile());
      result = { at: new Date().toISOString(), ok: true, text: `Connected. A 1×1 test image was uploaded (public id: ${r.publicId.slice(0, 40)}). You can delete it in the Cloudinary console.` };
    } catch (err) {
      const e = err as CloudinaryUploadError;
      result = { at: new Date().toISOString(), ok: false, text: `${e.message || 'Test failed'} (${e.code || 'CLD_UNKNOWN'})` };
    }
    setLastTest(result);
    try {
      window.localStorage.setItem(TEST_KEY, JSON.stringify(result));
    } catch {
      /* ignore */
    }
    setTesting(false);
  }, [settings, errors]);

  const setToggle = (id: CloudinaryPurpose, v: boolean) => setSettings((s) => ({ ...s, toggles: { ...s.toggles, [id]: v } }));

  if (loading) {
    return (
      <p className="text-xs text-neutral-500 flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading Cloudinary settings...
      </p>
    );
  }

  const input =
    'w-full h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 px-3 text-sm disabled:opacity-60';
  const disabled = !canManage;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2">
        <h3 className="text-sm font-bold flex items-center gap-2">
          <Cloud className="w-4 h-4" /> Cloudinary (optional upload path)
        </h3>
        <p className="text-[11px] text-neutral-500 leading-relaxed">
          Turn on the content types you want Cloudinary to handle. Everything that is switched off — and every
          long video, Reel, voice note and document — keeps using the existing upload system. If Cloudinary ever
          fails, the upload automatically falls back to the existing system. Cloudinary files are not included in the
          multi-cloud backup. No API secret is entered or stored here: uploads use an <b>unsigned upload preset</b>
          that you create in the Cloudinary console (restrict its formats, size and folder there).
        </p>
      </div>

      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
        <label className="flex items-center justify-between gap-3 text-sm font-semibold">
          <span>Use Cloudinary (master switch)</span>
          <input type="checkbox" className="h-5 w-5" disabled={disabled} checked={settings.enabled} onChange={(e) => setSettings((s) => ({ ...s, enabled: e.target.checked }))} />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Cloud name</label>
            <input className={input} disabled={disabled} value={settings.cloudName} onChange={(e) => setSettings((s) => ({ ...s, cloudName: e.target.value }))} placeholder="your-cloud-name" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Unsigned upload preset</label>
            <input className={input} disabled={disabled} value={settings.uploadPreset} onChange={(e) => setSettings((s) => ({ ...s, uploadPreset: e.target.value }))} placeholder="bana_unsigned" />
          </div>
        </div>

        <details className="text-xs">
          <summary className="cursor-pointer font-medium">Advanced: API base URL</summary>
          <input className={`${input} mt-2`} disabled={disabled} value={settings.apiBase} onChange={(e) => setSettings((s) => ({ ...s, apiBase: e.target.value }))} />
          <p className="mt-1 text-[11px] text-neutral-500">Leave as is unless Cloudinary documents a different API base for your account.</p>
        </details>
      </div>

      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2">
        <h4 className="text-xs font-bold">What goes through Cloudinary</h4>
        {CLOUDINARY_PURPOSES.map((p) => (
          <label key={p.id} className="flex items-center justify-between gap-3 py-1.5 border-b last:border-0 border-neutral-100 dark:border-neutral-800 text-sm">
            <span>
              <span className="font-medium">{p.label}</span>
              <span className="block text-[11px] text-neutral-500">{p.hint}</span>
            </span>
            <input type="checkbox" className="h-5 w-5 shrink-0" disabled={disabled || !settings.enabled} checked={settings.toggles[p.id]} onChange={(e) => setToggle(p.id, e.target.checked)} />
          </label>
        ))}
        <p className="text-[11px] text-neutral-500">Post videos and Reels are intentionally not listed: they stay on the existing system for large files.</p>
      </div>

      {settings.enabled && errors.length > 0 && (
        <p className="flex items-start gap-2 text-xs rounded-xl bg-neutral-100 dark:bg-neutral-900 p-3">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {errors.join(' ')}
        </p>
      )}

      {msg && (
        <p className={`flex items-start gap-2 text-xs rounded-xl p-3 ${msg.kind === 'ok' ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300' : msg.kind === 'error' ? 'bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300' : 'bg-neutral-100 dark:bg-neutral-900'}`} role="status">
          {msg.kind === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />} {msg.text}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={save} disabled={disabled || saving || !dirty} className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-neutral-950 text-white dark:bg-white dark:text-neutral-950 text-sm font-semibold disabled:opacity-50">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save configuration
        </button>
        <button type="button" onClick={runTest} disabled={testing || errors.length > 0} className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm font-semibold disabled:opacity-50">
          {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />} Test connection
        </button>
        {!canManage && <span className="text-[11px] text-neutral-500">Read-only: needs a full admin.</span>}
      </div>

      <div className="text-xs rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 space-y-0.5">
        <p className="font-semibold">Status</p>
        <p>Configured: {saved && saved.cloudName && saved.uploadPreset ? 'Yes' : 'No'} · Enabled: {saved?.enabled ? 'Yes' : 'No'}</p>
        <p>
          Last test: {lastTest ? `${new Date(lastTest.at).toLocaleString()} — ${lastTest.ok ? 'Connected' : 'Failed'}` : 'Not tested in this browser'}
        </p>
        {lastTest && <p className="text-neutral-600 dark:text-neutral-400 break-words">{lastTest.text}</p>}
        <p className="text-[11px] text-neutral-500 pt-1">The test uploads a 1×1 image straight from your browser. The Test button proves the cloud name and preset work; it does not read any secret.</p>
      </div>
    </div>
  );
}
