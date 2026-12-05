import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Lock, RefreshCw, ServerCrash, WifiOff } from 'lucide-react';
import { BanaLogo } from '@/src/components/common/BanaLogo';

type Kind = 'permission' | 'network' | 'server';

const COPY: Record<Kind, { title: string; body: string; code: string }> = {
  permission: {
    code: '403',
    title: 'Access Denied',
    body: 'You do not have permission to view this page or perform this action. Sign in with an account that has access, or return to the feed.',
  },
  network: {
    code: 'Offline',
    title: 'Network Error',
    body: 'BANA could not reach the network. Check your connection and try again.',
  },
  server: {
    code: '500',
    title: 'Server Error',
    body: 'Something went wrong on our side. Please try again in a moment.',
  },
};

/** One consistent BANA-branded status page (white background, black text, single accent). */
export function StatusPage({ kind }: { kind: Kind }) {
  const c = COPY[kind];
  const Icon = kind === 'permission' ? Lock : kind === 'network' ? WifiOff : kind === 'server' ? ServerCrash : AlertTriangle;
  return (
    <div className="min-h-screen flex items-center justify-center bg-white dark:bg-neutral-950 p-4">
      <div className="max-w-md w-full rounded-2xl border border-neutral-200 dark:border-neutral-800 p-8 text-center space-y-4">
        <div className="flex justify-center">
          <BanaLogo />
        </div>
        <div className="mx-auto h-12 w-12 rounded-full bg-neutral-100 dark:bg-neutral-900 text-neutral-950 dark:text-white flex items-center justify-center">
          <Icon className="w-6 h-6" />
        </div>
        <p className="font-display font-extrabold text-4xl text-neutral-950 dark:text-white tracking-tight">{c.code}</p>
        <h1 className="font-display font-bold text-lg text-neutral-950 dark:text-white">{c.title}</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{c.body}</p>
        <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-1">
          {kind !== 'permission' && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm font-semibold"
            >
              <RefreshCw className="w-4 h-4" /> Retry
            </button>
          )}
          <Link
            to="/discover"
            className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-neutral-950 text-white dark:bg-white dark:text-neutral-950 text-sm font-semibold"
          >
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
