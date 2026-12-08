import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Bookmark, BookmarkCheck, ChevronRight, Loader2, Music2, Pause, Play, Volume2, VolumeX } from 'lucide-react';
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
import { isAudioSaved, toggleSavedAudio } from '@/src/lib/savedAudio';
import { getDocsWithIndexFallback, sortByCreatedAtDesc } from '@/src/lib/firestoreQuery';

/**
 * Audio page (/audio/:audioId). The id is the reel the sound originally came from.
 * Shows the audio (cover, owner, a small player, usage numbers), a 3-column grid of videos made with it,
 * and "Use Audio" which opens the device Gallery straight away. The chosen video opens in the Reel editor
 * with this audio already attached.
 */
export function AudioPage() {
  const { audioId } = useParams();
  const navigate = useNavigate();
  const { firebaseUser, openAuthModal } = useAuth();
  const [original, setOriginal] = useState<BanaReel | null>(null);
  const [used, setUsed] = useState<BanaReel[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [saved, setSaved] = useState(false);
  const toast = useToast();
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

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

  useEffect(() => {
    setSaved(firebaseUser && audioId ? isAudioSaved(firebaseUser.uid, audioId) : false);
  }, [firebaseUser, audioId]);

  // Stop the preview when leaving the page.
  useEffect(() => () => audioRef.current?.pause(), []);

  /** "Use Audio": straight to the device Gallery. Must run inside the tap handler so the browser allows the picker. */
  const startUsing = () => {
    if (!firebaseUser) return openAuthModal('Sign in to make a video with this audio.');
    audioRef.current?.pause();
    galleryInputRef.current?.click();
  };

  const onGalleryPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return; // cancelled: stay on the Audio page with the audio still selected
    setPickedFile(file);
    setUploadOpen(true);
  };

  const toggleSave = () => {
    if (!firebaseUser || !original) return openAuthModal('Sign in to save audio.');
    const now = toggleSavedAudio(firebaseUser.uid, { id: original.id, title, authorUsername: original.authorUsername });
    setSaved(now);
    toast.success(now ? 'Audio saved.' : 'Audio removed from saved.');
  };

  const togglePlay = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => toast.error('This audio could not be played.'));
    else a.pause();
  };

  const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const totalSeconds = audioDuration || original?.durationSeconds || 0;
  const visibleUsed = showAll ? used : used.slice(0, 9);

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto px-4 py-4 space-y-5">
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/reels'))}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-600 dark:text-neutral-300"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>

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
            {/* Audio details */}
            <section className="flex items-center gap-4">
              <span className="relative h-24 w-24 shrink-0 rounded-full overflow-hidden bg-gradient-to-br from-brand to-indigo-600 flex items-center justify-center">
                {original.thumbnailUrl ? (
                  <img src={original.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Music2 className="w-9 h-9 text-white" />
                )}
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <h1 className="font-display font-extrabold text-xl leading-snug break-words flex items-start gap-1.5">
                  <Music2 className="w-5 h-5 mt-1 shrink-0 text-brand" />
                  <span>{title}</span>
                </h1>
                <Link to={`/profile/${original.authorUsername}`} className="flex items-center gap-1.5 text-sm text-neutral-600 dark:text-neutral-300 min-w-0">
                  <span className="shrink-0">by</span>
                  <span className="truncate font-medium">{original.authorName || `@${original.authorUsername}`}</span>
                  <LiveVerifiedBadge uid={original.authorId} size={14} />
                </Link>
                <p className="text-sm text-neutral-500" data-testid="audio-usage">
                  <span className="font-semibold text-neutral-800 dark:text-neutral-200 tabular-nums">{formatCompactNumber(used.length + 1)}</span>{' '}
                  {used.length + 1 === 1 ? 'reel' : 'reels'} •{' '}
                  <span className="font-semibold text-neutral-800 dark:text-neutral-200 tabular-nums">{formatCompactNumber(used.length)}</span>{' '}
                  {used.length === 1 ? 'use' : 'uses'}
                  {creators > 0 && <> · {formatCompactNumber(creators)} {creators === 1 ? 'creator' : 'creators'}</>}
                </p>
              </div>
            </section>

            {/* Actions */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={startUsing}
                className="h-12 rounded-xl bg-brand hover:bg-brand-hover text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Music2 className="w-4 h-4" /> Use Audio
              </button>
              <button
                type="button"
                onClick={toggleSave}
                aria-pressed={saved}
                className="h-12 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200/70 dark:hover:bg-neutral-700 text-neutral-900 dark:text-neutral-100 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                {saved ? <BookmarkCheck className="w-4 h-4 text-brand" /> : <Bookmark className="w-4 h-4" />}
                {saved ? 'Saved' : 'Save Audio'}
              </button>
            </div>
            <input
              ref={galleryInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/*"
              className="hidden"
              onChange={onGalleryPicked}
              data-testid="audio-gallery-input"
            />

            {/* Compact player (the sound of the original reel; no big video preview) */}
            <section className="rounded-2xl bg-neutral-100 dark:bg-neutral-900 px-3 py-2.5 flex items-center gap-3">
              <audio
                ref={audioRef}
                src={original.videoUrl}
                preload="none"
                muted={muted}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onLoadedMetadata={(e) => setAudioDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
                onTimeUpdate={(e) => setAudioTime(e.currentTarget.currentTime)}
                className="hidden"
              />
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause audio' : 'Play audio'}
                className="h-10 w-10 shrink-0 rounded-full bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 flex items-center justify-center"
              >
                {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
              </button>
              <span className="text-xs tabular-nums text-neutral-600 dark:text-neutral-300 shrink-0">
                {clock(audioTime)} / {clock(totalSeconds)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(1, Math.floor(totalSeconds * 10))}
                value={Math.floor(audioTime * 10)}
                onChange={(e) => {
                  const t = Number(e.target.value) / 10;
                  if (audioRef.current) audioRef.current.currentTime = t;
                  setAudioTime(t);
                }}
                aria-label="Seek audio"
                className="flex-1 min-w-0 accent-[var(--color-brand)]"
              />
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200"
              >
                {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
            </section>

            {/* Videos using this audio */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">Videos using this audio</h2>
                {used.length > 9 && (
                  <button type="button" onClick={() => setShowAll((v) => !v)} className="inline-flex items-center gap-0.5 text-sm font-semibold text-brand">
                    {showAll ? 'Show less' : 'See all'} <ChevronRight className={`w-4 h-4 ${showAll ? 'rotate-90' : ''}`} />
                  </button>
                )}
              </div>
              {used.length === 0 ? (
                <p className="text-sm text-neutral-500 rounded-2xl border border-dashed border-neutral-300 dark:border-neutral-700 p-6 text-center">
                  Nobody has used this audio yet. Be the first!
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-1.5">
                  {visibleUsed.map((r) => (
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
          initialFile={pickedFile}
          audio={{ id: original.id, title, sourceUrl: original.videoUrl }}
        />
      )}
    </AppShell>
  );
}

function ReelTile({ reel }: { reel: BanaReel }) {
  return (
    <Link
      to={`/reels?reel=${reel.id}`}
      className="relative block aspect-[9/14] rounded-xl overflow-hidden bg-neutral-900 group"
      aria-label={`Watch ${reel.caption || reel.title || 'reel'} by ${reel.authorUsername}`}
    >
      {reel.thumbnailUrl ? (
        <img src={reel.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300" />
      ) : (
        <video src={`${reel.videoUrl}#t=0.001`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
      <span className="absolute bottom-1.5 left-2 inline-flex items-center gap-1 text-white text-[12px] font-bold drop-shadow">
        <Play className="w-3 h-3 fill-white" /> {formatCompactNumber(reel.viewsCount || 0)}
      </span>
    </Link>
  );
}
