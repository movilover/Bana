import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

const state: any = { cloudinary: null as any, broker: '', enabled: true, fetchImpl: null as any, assets: [] as any[], testResult: { ok: true, latencyMs: 12, message: 'connected' } };
vi.mock('@/src/firebase', () => ({ db: {}, auth: { currentUser: { emailVerified: true } } }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), query: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), doc: vi.fn(),
  getDoc: vi.fn(async () => ({ exists: () => !!state.cloudinary, data: () => state.cloudinary })),
  getDocs: vi.fn(async () => ({ size: state.assets.length, docs: state.assets.map((a: any) => ({ data: () => a })) })),
}));
vi.mock('@/src/lib/storage/storageManager', () => ({
  resolveActivePrimaryAndBackup: vi.fn(async () => ({ primary: { label: 'Cloudflare R2', enabled: state.enabled, requiresBilling: false, billingApproved: false }, backup: null })),
  buildStorageAdapter: () => ({ testConnection: async () => state.testResult }),
}));
vi.mock('@/src/lib/storage/adapters/workerBrokerAdapter', () => ({ resolveBrokerBaseUrl: () => state.broker }));

import { AdminVideoDiagnostics } from '@/src/components/admin/AdminVideoDiagnostics';

const run = async () => { fireEvent.click(screen.getByRole('button', { name: /run diagnostics/i })); await waitFor(() => expect(screen.getByText(/Recent upload history/)).toBeTruthy()); };
beforeEach(() => { localStorage.clear(); state.cloudinary = null; state.broker = ''; state.enabled = true; state.assets = []; state.testResult = { ok: true, latencyMs: 12, message: 'connected' }; (globalThis as any).fetch = vi.fn(); });
afterEach(cleanup);

describe('Admin Video Upload Diagnostics', () => {
  it('flags the missing Media Broker as the blocking problem and does not call the network', async () => {
    render(<AdminVideoDiagnostics canManage />);
    await run();
    expect(screen.getByText('UPL_CFG_001')).toBeTruthy();
    expect(screen.getByText(/most likely reason uploads fail/i)).toBeTruthy();
    expect((globalThis as any).fetch).not.toHaveBeenCalled();
  });
  it('healthy broker: reachable + CORS ok + connection test ok', async () => {
    state.broker = 'https://broker.example.workers.dev';
    (globalThis as any).fetch = vi.fn(async () => ({ ok: true, status: 200 }));
    render(<AdminVideoDiagnostics canManage />);
    await run();
    expect(screen.getByText(/CORS allows this origin/)).toBeTruthy();
    expect(screen.getByText(/Connected \(12 ms\)/)).toBeTruthy();
    expect(screen.queryByText('UPL_CFG_001')).toBeNull();
  });
  it('unreachable / CORS-blocked broker gives an honest explanation and the exact origin to allow', async () => {
    state.broker = 'https://broker.example.workers.dev';
    (globalThis as any).fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    render(<AdminVideoDiagnostics canManage />);
    await run();
    expect(screen.getByText('NET_002')).toBeTruthy();
    expect(screen.getByText(/cannot tell these apart/i)).toBeTruthy();
    expect(screen.getByText(new RegExp(`add ${window.location.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'))).toBeTruthy();
  });
  it('counts real upload history incl. stuck uploads, and persists the last report', async () => {
    state.broker = 'https://b.example';
    (globalThis as any).fetch = vi.fn(async () => ({ ok: true, status: 200 }));
    const old = { toMillis: () => Date.now() - 60 * 60 * 1000 };
    state.assets = [
      { lifecycleStatus: 'ready', createdAt: { toMillis: () => Date.now() } },
      { lifecycleStatus: 'upload_failed', errorMessage: 'broker 500', createdAt: old },
      { lifecycleStatus: 'uploading', createdAt: old },
      { lifecycleStatus: 'uploading', createdAt: { toMillis: () => Date.now() } },
    ];
    render(<AdminVideoDiagnostics canManage />);
    await run();
    expect(screen.getByText(/1 succeeded, 2 failed or stuck, 1 in progress/)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('bana.admin.videoDiagnostics.v1')!).checks.length).toBeGreaterThan(5);
  });
  it('never prints secrets or links from error text', async () => {
    state.broker = 'https://b.example';
    (globalThis as any).fetch = vi.fn(async () => ({ ok: true, status: 200 }));
    state.testResult = { ok: false, latencyMs: 5, message: 'denied https://x.y/z?token=abcdef key=VERYSECRETVALUE0123456789VERYSECRETVALUE' };
    render(<AdminVideoDiagnostics canManage />);
    await run();
    const text = document.body.textContent || '';
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toContain('VERYSECRETVALUE');
  });
  it('Cloudinary row: not enabled by default', async () => {
    render(<AdminVideoDiagnostics canManage />);
    await run();
    expect(screen.getByText(/Not enabled\. All uploads use the existing system/)).toBeTruthy();
  });
  it('Cloudinary row: lists the enabled content types, and flags a bad configuration', async () => {
    state.cloudinary = { enabled: true, cloudName: 'demo', uploadPreset: 'bana_unsigned', toggles: { profilePicture: true, storyVideo: true } };
    render(<AdminVideoDiagnostics canManage />);
    await run();
    expect(screen.getByText(/Enabled for: profilePicture, storyVideo/)).toBeTruthy();
    cleanup();
    state.cloudinary = { enabled: true, cloudName: '', uploadPreset: '', toggles: {} };
    render(<AdminVideoDiagnostics canManage />);
    await run();
    expect(screen.getByText('CLD_CFG_001')).toBeTruthy();
  });
});
