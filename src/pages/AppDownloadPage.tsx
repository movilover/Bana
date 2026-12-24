import React, { useEffect, useState } from 'react';

export function AppDownloadPage() {
  const [release, setRelease] = useState<{ url: string; version: string } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'none' | 'error'>('loading');
  useEffect(() => {
    (async () => {
      const meta = await (await fetch(`${(import.meta as any).env.BASE_URL}app-release.json`, { cache: 'no-store' })).json();
      if (meta.apkUrl) {
        setRelease({ url: meta.apkUrl, version: meta.version });
        return setState('ready');
      }
      const res = await fetch(`https://api.github.com/repos/${meta.repo}/releases/latest`);
      if (res.status === 404) return setState('none');
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const apk = data.assets?.find((a: any) => a.name === meta.apkName);
      if (!apk) return setState('none');
      setRelease({ url: apk.browser_download_url, version: data.name });
      setState('ready');
    })().catch(() => setState('error'));
  }, []);
  return (
    <div className="max-w-md mx-auto px-4 py-10 text-center space-y-4">
      <h1 className="text-2xl font-extrabold">BANA for Android</h1>
      {state === 'loading' && <p className="text-sm text-neutral-500">Checking the latest version…</p>}
      {state === 'none' && <p className="text-sm text-neutral-500">The Android app has not been published yet.</p>}
      {(state === 'none' || state === 'error') && (
        <a className="block text-xs font-semibold text-brand" href="https://github.com/movilover/Bana/releases" target="_blank" rel="noopener noreferrer">See all releases</a>
      )}
      {state === 'error' && <p className="text-sm text-neutral-500">Could not check the latest version. Please try again later.</p>}
      {release && (<>
        <p className="text-sm text-neutral-500">{release.version}</p>
        <a href={release.url} className="inline-flex h-11 items-center rounded-xl bg-brand-solid px-6 text-sm font-bold text-white">Download APK</a>
      </>)}
    </div>
  );
}
