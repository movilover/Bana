import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Film, Loader2, Music2, Play, Plus } from 'lucide-react';
import { collection, doc, getDoc, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { useAuth } from '@/src/contexts/AuthContext';
import type { BanaReel } from '@/src/types/bana';
import { AppShell } from '@/src/components/layout/AppShell';
import { Avatar } from '@/src/components/common/Avatar';
import { ReelUploadModal } from '@/src/components/reels/ReelUploadModal';
import { formatCompactNumber, formatRelativeTime } from '@/src/lib/mediaUtils';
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
  const [used, setUsed] = useState<BanaReel[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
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

  const startUsing = () => {
    if (!firebaseUser) return openAuthModal('Sign in to make a video with this audio.');
    setUploadOpen(true);
  };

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
            <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex gap-4">
              <Link
                to={`/reels?reel=${original.id}`}
                className="relative h-28 w-20 shrink-0 rounded-xl overflow-hidden bg-neutral-900"
                aria-label="Watch the original video"
              >
                {original.thumbnailUrl ? (
                  <img src={original.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <video src={`${original.videoUrl}#t=0.001`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                  <Play className="w-6 h-6 text-white fill-white" />
                </span>
              </Link>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                  <Music2 className="w-3.5 h-3.5" /> Audio
                </p>
                <h1 className="font-display font-bold text-lg leading-snug break-words">{title}</h1>
                <Link to={`/profile/${original.authorUsername}`} className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-300">
                  <Avatar src={original.authorAvatar} name={original.authorName} size="xs" />
                  <span className="truncate font-medium">@{original.authorUsername}</span>
                </Link>
                <p className="text-xs text-neutral-500" data-testid="audio-usage">
                  <span className="font-semibold text-neutral-900 dark:text-white tabular-nums">{formatCompactNumber(used.length)}</span>{' '}
                  {used.length === 1 ? 'video' : 'videos'} use this audio ·{' '}
                  <span className="font-semibold text-neutral-900 dark:text-white tabular-nums">{formatCompactNumber(creators)}</span>{' '}
                  {creators === 1 ? 'person' : 'people'}
                </p>
              </div>
            </section>

            <button
              type="button"
              onClick={startUsing}
              className="w-full h-12 rounded-xl bg-brand hover:bg-brand-hover text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Plus className="w-4 h-4" /> Use this audio
            </button>

            <section className="space-y-2">
              <h2 className="text-sm font-bold">Original video</h2>
              <ReelTile reel={original} badge="Original" />
            </section>

            <section className="space-y-2">
              <h2 className="text-sm font-bold">Videos using this audio ({used.length})</h2>
              {used.length === 0 ? (
                <p className="text-sm text-neutral-500 rounded-2xl border border-dashed border-neutral-300 dark:border-neutral-700 p-6 text-center">
                  Nobody has used this audio yet. Be the first!
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {used.map((r) => (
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
          onClose={() => setUploadOpen(false)}
          onUploaded={() => setReloadKey((n) => n + 1)}
          audio={{ id: original.id, title, sourceUrl: original.videoUrl }}
        />
      )}
    </AppShell>
  );
}

function ReelTile({ reel, badge }: { reel: BanaReel; badge?: string }) {
  return (
    <Link
      to={`/reels?reel=${reel.id}`}
      className="relative block aspect-[9/14] rounded-xl overflow-hidden bg-neutral-900 group"
      aria-label={`Watch ${reel.caption || reel.title || 'reel'} by ${reel.authorUsername}`}
    >
      {reel.thumbnailUrl ? (
        <img src={reel.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <video src={`${reel.videoUrl}#t=0.001`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
      {badge && <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full bg-white/90 text-neutral-900 text-[10px] font-bold">{badge}</span>}
      <div className="absolute bottom-1.5 left-2 right-2 text-white">
        <p className="text-[11px] font-semibold truncate">@{reel.authorUsername}</p>
        <p className="text-[10px] opacity-80 flex items-center gap-1">
          <Film className="w-3 h-3" /> {formatCompactNumber(reel.viewsCount || 0)} · {formatRelativeTime(reel.createdAt)}
        </p>
      </div>
    </Link>
  );
}
