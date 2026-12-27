import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { AdCampaign } from '@/src/types/bana';
import { useAuth } from '@/src/contexts/AuthContext';
import { fetchAdvertisingSettings, fetchEligibleAdsForPlacement, trackAdDelivery } from '@/src/lib/ads';

const SKIP_AFTER_SECONDS = 5;
const NEVER_BEFORE_SECONDS = 60;
const NEVER_IN_LAST_SECONDS = 30;

/**
 * Admin-controlled "Sponsored" mid-roll for long feed videos.
 * - Off unless the admin turns it on (advertisingSettings.midRollEnabled).
 * - Only videos at least midRollMinDurationSeconds long (default 5 minutes).
 * - Never in the first minute or the last 30 seconds, never while the video is fullscreen,
 *   at most ONE ad per video per browser session.
 * - Plays only BANA-approved video campaigns; adults only (same rule as feed ads).
 * - Skippable after 5 seconds; the video resumes from exactly where it paused.
 */
const MIDROLL_GAP_MS = 120_000;
let lastMidRollAt = Date.now() - 60_000;

export function MidRollAd({
  videoRef,
  postId,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  postId: string;
}) {
  const { firebaseUser, profile, settings } = useAuth();
  const [ad, setAd] = useState<AdCampaign | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(SKIP_AFTER_SECONDS);
  const state = useRef({ armed: false, enabled: false, minDuration: 300, pct: 40, triggered: false, busy: false });
  const sessionKey = `bana_midroll_${postId}`;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (sessionStorage.getItem(sessionKey)) state.current.triggered = true;
    } catch {
      // ignore storage problems
    }

    const onPlay = async () => {
      if (state.current.armed || state.current.triggered) return;
      state.current.armed = true;
      try {
        const s = await fetchAdvertisingSettings();
        state.current.enabled = s.adsEnabled && s.midRollEnabled === true;
        state.current.minDuration = Math.max(120, Number(s.midRollMinDurationSeconds || 300));
        state.current.pct = Math.max(20, Math.min(80, Number(s.midRollPositionPct || 40)));
      } catch {
        state.current.enabled = false;
      }
    };

    const onTime = async () => {
      const st = state.current;
      if (!st.enabled || st.triggered || st.busy) return;
      if (Date.now() - lastMidRollAt < MIDROLL_GAP_MS) return;
      const d = video.duration;
      const t = video.currentTime;
      if (!Number.isFinite(d) || d < st.minDuration) return;
      if (t < NEVER_BEFORE_SECONDS || d - t < NEVER_IN_LAST_SECONDS) return;
      if (t < (d * st.pct) / 100) return;
      if (document.fullscreenElement) return; // never interrupt fullscreen playback
      st.busy = true;
      lastMidRollAt = Date.now();
      try {
        const isAdult = !profile?.isMinor && (!settings?.birthYear || new Date().getFullYear() - settings.birthYear >= 18);
        const ads = await fetchEligibleAdsForPlacement('home_feed', { isAdult, viewerUid: firebaseUser?.uid });
        const pick = ads.find((a) => a.creativeType === 'video' && a.creativeUrl);
        st.triggered = true;
        try {
          sessionStorage.setItem(sessionKey, '1');
        } catch {
          // ignore
        }
        if (pick && !video.paused) {
          video.pause();
          setSecondsLeft(SKIP_AFTER_SECONDS);
          setAd(pick);
          void trackAdDelivery(pick, 'home_feed', 'impression', firebaseUser?.uid);
        }
      } finally {
        st.busy = false;
      }
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('timeupdate', onTime);
    return () => {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('timeupdate', onTime);
    };
  }, [videoRef, sessionKey, firebaseUser?.uid, profile?.isMinor, settings?.birthYear]);

  useEffect(() => {
    if (!ad) return;
    setSecondsLeft(SKIP_AFTER_SECONDS);
    const id = window.setInterval(() => setSecondsLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => window.clearInterval(id);
  }, [ad]);

  const finish = () => {
    setAd(null);
    const v = videoRef.current;
    if (v) void v.play().catch(() => {});
  };

  if (!ad) return null;

  let domain = '';
  try {
    domain = new URL(ad.destinationUrl).hostname.replace(/^www\./, '');
  } catch {
    domain = '';
  }

  return (
    <div className="absolute inset-0 z-20 bg-black flex flex-col" role="dialog" aria-label="Sponsored video advertisement">
      <div className="flex items-center justify-between px-3 py-2 text-[11px] text-white">
        <span className="font-mono font-semibold">Sponsored · {ad.advertiserName || ad.campaignName}</span>
        <button
          type="button"
          disabled={secondsLeft > 0}
          onClick={finish}
          className="px-3 py-1 rounded-full bg-white text-black font-semibold disabled:bg-white/40 disabled:text-black/60"
        >
          {secondsLeft > 0 ? `Skip in ${secondsLeft}` : 'Skip ad'}
        </button>
      </div>
      <video
        src={ad.creativeUrl}
        autoPlay
        playsInline
        onEnded={finish}
        onError={finish}
        className="flex-1 min-h-0 w-full object-contain bg-black"
      />
      <div className="flex items-center justify-between gap-2 px-3 py-2 text-white">
        <div className="min-w-0">
          <p className="text-xs font-bold truncate">{ad.headline}</p>
          {domain && <p className="text-[11px] text-neutral-300 truncate">{domain}</p>}
        </div>
        <a
          href={ad.destinationUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => void trackAdDelivery(ad, 'home_feed', 'click', firebaseUser?.uid)}
          className="shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white text-black text-xs font-semibold"
        >
          {ad.ctaLabel || 'Learn More'} <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  );
}
