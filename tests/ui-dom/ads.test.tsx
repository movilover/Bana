import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';

const settingsDoc: { data: any } = { data: undefined };
const campaigns: any[] = [];
vi.mock('@/src/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  addDoc: vi.fn(), collection: vi.fn(), doc: vi.fn(), getDoc: vi.fn(async () => ({ exists: () => !!settingsDoc.data, data: () => settingsDoc.data })),
  getDocs: vi.fn(), limit: vi.fn(), orderBy: vi.fn(), query: vi.fn(), serverTimestamp: () => 'TS', setDoc: vi.fn(), where: vi.fn(),
}));
vi.mock('@/src/lib/firestoreQuery', () => ({ getDocsWithIndexFallback: vi.fn(async () => ({ items: campaigns })), sortByCreatedAtDesc: () => 0 }));
const invoke = vi.fn(async () => ({ recorded: true }));
vi.mock('@/src/lib/firebasePlan', () => ({ invokeCloudFunction: (...a: any[]) => (invoke as any)(...a) }));
vi.mock('@/src/lib/monetization', () => ({ getOrCreateSessionKey: () => 'sess' }));
vi.mock('@/src/contexts/AuthContext', () => ({ useAuth: () => ({ firebaseUser: { uid: 'viewer' } }) }));

import { clampFeedAdInterval, DEFAULT_ADVERTISING_SETTINGS, fetchEligibleAdsForPlacement } from '@/src/lib/ads';
import { SponsoredAdCard } from '@/src/components/ads/SponsoredAdCard';

const ad = (id: string, creativeType: 'image' | 'video') => ({
  id, advertiserId: 'adv', campaignName: id, headline: id, bodyText: 'b', creativeUrl: 'x', creativeType, destinationUrl: 'https://example.com',
  totalBudgetUsd: 100, spentUsd: 0, startDate: '2000-01-01', endDate: '2999-01-01', status: 'active', impressions: 0, clicks: 0, dailyBudgetUsd: 5, minorSafeAttested: true,
});

describe('advertising frequency & eligibility', () => {
  it('default is one ad after every 10 posts', () => {
    expect(DEFAULT_ADVERTISING_SETTINGS.feedAdInterval).toBe(10);
    expect(DEFAULT_ADVERTISING_SETTINGS.allowedCreativeTypes).toEqual(['image', 'video']);
  });
  it('admin interval is clamped between 10 and 30 and falls back to 10', () => {
    expect([clampFeedAdInterval(3), clampFeedAdInterval(8), clampFeedAdInterval(1), clampFeedAdInterval(999), clampFeedAdInterval('x')]).toEqual([10, 10, 10, 30, 10]);
  });
  it('no active campaigns -> empty list (no blank Ad Card)', async () => {
    campaigns.length = 0;
    expect(await fetchEligibleAdsForPlacement('home_feed', { isAdult: true })).toEqual([]);
  });
  it('minors never receive ads', async () => {
    campaigns.splice(0, campaigns.length, ad('a1', 'image'));
    expect(await fetchEligibleAdsForPlacement('home_feed', { isAdult: false })).toEqual([]);
  });
});

describe('Sponsored card impressions are real', () => {
  let trigger: (ratio: number) => void;
  beforeEach(() => {
    vi.useFakeTimers();
    invoke.mockClear();
    (globalThis as any).IntersectionObserver = class {
      cb: any;
      constructor(cb: any) { this.cb = cb; trigger = (ratio: number) => this.cb([{ isIntersecting: ratio > 0, intersectionRatio: ratio }]); }
      observe() {} disconnect() {} unobserve() {}
    };
    sessionStorage.clear();
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('labels the ad "Sponsored"', () => {
    const { container } = render(<SponsoredAdCard campaign={ad('s1', 'image') as any} placement="home_feed" variant="feed" />);
    expect(container.textContent).toContain('Sponsored');
  });
  it('is NOT counted while off-screen', () => {
    render(<SponsoredAdCard campaign={ad('s2', 'image') as any} placement="home_feed" variant="feed" />);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(invoke).not.toHaveBeenCalled();
  });
  it('is counted once after >=50% visible for 1 second', async () => {
    render(<SponsoredAdCard campaign={ad('s3', 'image') as any} placement="home_feed" variant="feed" />);
    act(() => trigger(0.6));
    await act(async () => { vi.advanceTimersByTime(1100); await Promise.resolve(); });
    const impressions = invoke.mock.calls.filter((c: any[]) => c[1]?.eventType === 'impression');
    expect(impressions).toHaveLength(1);
  });
  it('scrolling away before 1 second does not count', () => {
    render(<SponsoredAdCard campaign={ad('s4', 'image') as any} placement="home_feed" variant="feed" />);
    act(() => trigger(0.8));
    act(() => { vi.advanceTimersByTime(500); });
    act(() => trigger(0));
    act(() => { vi.advanceTimersByTime(3000); });
    expect(invoke).not.toHaveBeenCalled();
  });
});
