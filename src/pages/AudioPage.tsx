import { useWithViews } from '@/src/lib/useWithViews';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Bookmark, BookmarkCheck, ChevronRight, Film, Loader2, Music2, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { collection, doc, getDoc, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { useAuth } from '@/src/contexts/AuthContext';
import type { BanaReel } from '@/src/types/bana';
import { AppShell } from '@/src/components/layout/AppShell';
import { Avatar } from '@/src/components/common/Avatar';
import { ReelUploadModal } from '@/src/components/reels/ReelUploadModal';
import { formatCompactNumber } from '@/src/lib/mediaUtils';
import { LiveVerifiedBadge } from '@/src/components/common/LiveVerifiedBadge';
import { useToast } from '@/src/contexts/ToastContext';
import { getDocsWithIndexFallback, sortByCreatedAtDesc } from '@/src/lib/firestoreQuery';

/**
 * Audio page (/audio/:audioId). The id is the reel the sound originally came from.
 * Shows the original video, how many videos / people use this audio, every video made with it, and a
 * "Use this audio" button that opens the normal Reel upload with this sound attached.
 */
export function AudioPage() {
  const { audioId } = useParams();
  const navigate = useNavigate();
  const { firebaseUser, openAuthModal } = useAuth();
  const [original, setOriginal] = useState<BanaReel | null>(null);
  const [storedUsed, setUsed] = useState<BanaReel[]>([]);
  const used = useWithViews(storedUsed);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const toast = useToast();
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [showAll, setShowAll] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [pos, setPos] = useState({ t: 0, d: 0 });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!audioId) return;
    let cancelled = false;
    setLoading(true);
    setMissing(false);
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'reels', audioId));
        if (cancelled) return;
        if (!snap.exists()) {
          setMissing(true);
          setLoading(false);
          return;
        }
        const src = { id: snap.id, ...(snap.data() as Omit<BanaReel, 'id'>) } as BanaReel;
        setOriginal(src);
        const res = await getDocsWithIndexFallback<BanaReel>(
          query(
            collection(db, 'reels'),
            where('status', '==', 'active'),
            where('visibility', '==', 'public'),
            where('audioId', '==', audioId),
            orderBy('createdAt', 'desc'),
            limit(60)
          ),
          query(
            collection(db, 'reels'),
            where('status', '==', 'active'),
            where('visibility', '==', 'public'),
            where('audioId', '==', audioId),
            limit(60)
          ),
          sortByCreatedAtDesc
        );
        if (!cancelled) setUsed(res.items.filter((r) => r.id !== audioId));
      } catch {
        if (!cancelled) setMissing(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [audioId, reloadKey]);

  const creators = useMemo(() => new Set(used.map((r) => r.authorId)).size, [used]);
  const title =
    original && original.soundName && original.soundName !== 'Original Audio'
      ? original.soundName
      : original
      ? `Original Audio · ${original.authorName}`
      : 'Audio';

  // "Save Audio" is stored per user on this device (no database or rules change needed).
  const savedKey = `bana_saved_audio_${firebaseUser?.uid || 'guest'}`;
  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem(savedKey) || '[]') as Array<{ id: string }>;
      setSaved(Boolean(audioId) && list.some((x) => x.id === audioId));
    } catch {
      setSaved(false);
    }
  }, [savedKey, audioId]);

  const toggleSave = () => {
    if (!firebaseUser) return openAuthModal('Sign in to save this audio.');
    if (!original || !audioId) return;
    try {
      const list = (JSON.parse(localStorage.getItem(savedKey) || '[]') as Array<{ id: string; title: string }>).filter(
        (x) => x.id !== audioId
      );
      const next = saved ? list : [{ id: audioId, title }, ...list].slice(0, 100);
      localStorage.setItem(savedKey, JSON.stringify(next));
      setSaved(!saved);
      toast.success(saved ? 'Audio removed from saved.' : 'Audio saved.');
    } catch {
      toast.error('Could not save audio on this device.');
    }
  };

  /**
   * "Use Audio": opens the device Gallery immediately. The file picker must be triggered synchronously by the tap,
   * so the only thing done before it is the sign-in check. The audio stays selected on this page while the
   * Reel editor is open and when it is closed again.
   */
  const startUsing = () => {
    if (!firebaseUser) return openAuthModal('Sign in to make a video with this audio.');
    galleryRef.current?.click();
  };

  const onGalleryPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      toast.error('Please choose a video. Photos cannot be turned into a Reel yet.');
      return;
    }
    setPickedFile(file);
    setUploadOpen(true);
  };

  const togglePlay = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => toast.error('Could not play this audio.'));
    else a.pause();
  };

  const clock = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
  const shownReels = showAll ? used : used.slice(0, 9);

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto px-4 py-4 space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/reels'))}
            aria-label="Back"
            className="h-10 w-10 -ml-2 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="font-display font-bold text-base">Audio</h2>
          <span className="w-10" aria-hidden="true" />
        </div>

        {loading ? (
          <div className="py-20 flex justify-center text-neutral-400">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : missing || !original ? (
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-8 text-center space-y-3">
            <Music2 className="w-8 h-8 mx-auto text-neutral-400" />
            <p className="font-semibold">This audio is not available.</p>
            <p className="text-sm text-neutral-500">The original video may have been removed.</p>
            <button type="button" onClick={() => setReloadKey((n) => n + 1)} className="text-sm font-semibold text-brand">
              Try again
            </button>
          </div>
        ) : (
          <>
            {/* Audio info */}
            <section className="flex items-center gap-4">
              <div className="h-24 w-24 shrink-0 rounded-full overflow-hidden bg-gradient-to-br from-brand to-indigo-700 flex items-center justify-center ring-4 ring-white dark:ring-neutral-900 shadow-md">
                {original.thumbnailUrl ? (
                  <img src={original.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Music2 className="w-9 h-9 text-white" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <h1 className="font-display font-bold text-xl leading-snug break-words flex items-start gap-1.5">
                  <Music2 className="w-5 h-5 mt-1 shrink-0" />
                  <span>{title}</span>
                </h1>
                <Link
                  to={`/profile/${original.authorUsername}`}
                  className="inline-flex items-center gap-1.5 text-sm text-neutral-600 dark:text-neutral-300 max-w-full"
                >
                  <span className="truncate">by {original.authorName || `@${original.authorUsername}`}</span>
                  <LiveVerifiedBadge uid={original.authorId} size={14} />
                </Link>
                <p className="text-xs text-neutral-500" data-testid="audio-usage">
                  <span className="font-semibold text-neutral-800 dark:text-neutral-200 tabular-nums">{formatCompactNumber(used.length)}</span>{' '}
                  {used.length === 1 ? 'reel' : 'reels'} ·{' '}
                  <span className="font-semibold text-neutral-800 dark:text-neutral-200 tabular-nums">{formatCompactNumber(creators)}</span>{' '}
                  {creators === 1 ? 'creator' : 'creators'}
                </p>
              </div>
            </section>

            {/* Actions */}
            <div className="grid grid-cols-[3fr_2fr] gap-3">
              <button
                type="button"
                onClick={startUsing}
                className="h-12 rounded-xl bg-brand-solid hover:bg-brand-solid-hover text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Music2 className="w-4 h-4" /> Use Audio
              </button>
              <button
                type="button"
                onClick={toggleSave}
                aria-pressed={saved}
                className="h-12 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-900 dark:text-neutral-100 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                {saved ? <BookmarkCheck className="w-4 h-4 text-brand" /> : <Bookmark className="w-4 h-4" />}
                {saved ? 'Saved' : 'Save Audio'}
              </button>
            </div>
            <input ref={galleryRef} type="file" accept="video/*" onChange={onGalleryPick} className="hidden" data-testid="audio-gallery-input" />

            {/* Compact player */}
            <section className="flex items-center gap-3 rounded-2xl bg-neutral-100 dark:bg-neutral-900 px-3 py-2.5">
              <audio
                ref={audioRef}
                src={original.videoUrl}
                preload="metadata"
                muted={muted}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onLoadedMetadata={(e) => setPos((p) => ({ ...p, d: e.currentTarget.duration || 0 }))}
                onTimeUpdate={(e) => setPos({ t: e.currentTarget.currentTime, d: e.currentTarget.duration || 0 })}
                className="hidden"
              />
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause audio' : 'Play audio'}
                className="h-10 w-10 shrink-0 rounded-full bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 flex items-center justify-center"
              >
                {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 ml-0.5 fill-current" />}
              </button>
              <span className="text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-300 shrink-0">
                {clock(pos.t)} / {clock(pos.d)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(1, pos.d)}
                step={0.1}
                value={Math.min(pos.t, Math.max(1, pos.d))}
                onChange={(e) => {
                  if (audioRef.current) audioRef.current.currentTime = Number(e.target.value);
                }}
                aria-label="Audio position"
                className="flex-1 min-w-0 accent-[#0866FF]"
              />
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </section>

            {/* Videos using this audio */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">Videos using this audio</h2>
                {used.length > 9 && (
                  <button
                    type="button"
                    onClick={() => setShowAll((v) => !v)}
                    className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand"
                  >
                    {showAll ? 'Show less' : 'See all'} <ChevronRight className={`w-3.5 h-3.5 ${showAll ? 'rotate-90' : ''}`} />
                  </button>
                )}
              </div>
              {used.length === 0 ? (
                <p className="text-sm text-neutral-500 rounded-2xl border border-dashed border-neutral-300 dark:border-neutral-700 p-6 text-center">
                  Nobody has used this audio yet. Be the first!
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-1.5">
                  {shownReels.map((r) => (
                    <ReelTile key={r.id} reel={r} />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {original && (
        <ReelUploadModal
          isOpen={uploadOpen}
          onClose={() => {
            setUploadOpen(false);
            setPickedFile(null);
          }}
          onUploaded={() => setReloadKey((n) => n + 1)}
          audio={{ id: original.id, title, sourceUrl: original.videoUrl }}
          initialFile={pickedFile}
        />
      )}
    </AppShell>
  );
}

function ReelTile({ reel }: { reel: BanaReel }) {
  return (
    <Link
      to={`/reels?reel=${reel.id}`}
      className="relative block aspect-[3/4] rounded-lg overflow-hidden bg-neutral-900 group"
      aria-label={`Watch ${reel.caption || reel.title || 'reel'} by ${reel.authorUsername}`}
    >
      {reel.thumbnailUrl ? (
        <img src={reel.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <video src={`${reel.videoUrl}#t=0.001`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
      <div className="absolute bottom-1.5 left-2 right-2 text-white">
        <p className="text-[11px] font-bold flex items-center gap-1">
          <Play className="w-3 h-3 fill-current" /> {formatCompactNumber(reel.viewsCount || 0)}
        </p>
      </div>
    </Link>
  );
}
