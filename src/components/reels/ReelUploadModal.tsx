import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Upload,
  Film,
  Image as ImageIcon,
  Subtitles,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Camera,
  Music2,
  Scissors,
  SlidersHorizontal,
  Play,
  Pause,
  Send,
} from 'lucide-react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/contexts/ToastContext';
import { DISCOVERY_CATEGORIES, type DiscoveryCategory } from '@/src/types/bana';
import {
  compressImageFile,
  extractVideoThumbnail,
  uploadMediaWithMetadata,
  uploadMediaWithProgress,
} from '@/src/lib/mediaUtils';
import {
  captureFrameFromVideoElement,
  formatDurationClock,
  inspectAndValidateVideo,
  SPARK_RECOMMENDED_VIDEO_MB,
  type VideoInspectionResult,
} from '@/src/lib/videoUtils';
import { FIREBASE_PLAN_MODE } from '@/src/lib/firebasePlan';
import {
  Dropzone,
  Field,
  ModalShell,
  ProgressBar,
  btnPrimary,
  btnSecondary,
  inputCls,
  textareaCls,
} from '@/src/components/create/uploadUi';
import {
  completeUploadTask,
  dismissUploadTask,
  failUploadTask,
  fileFingerprint,
  isDuplicateUpload,
  startUploadTask,
  updateUploadTask,
} from '@/src/lib/uploadTracker';
import { classifyUploadError, uploadErrorToText } from '@/src/lib/uploadErrors';
import { formatFirebaseErrorMessage, logFirestoreError, OperationType } from '@/src/lib/firebaseErrors';

interface ReelUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploaded?: () => void;
  /** "Use this audio": the new reel is made with this sound (see the Audio page). */
  audio?: { id: string; title: string; sourceUrl: string } | null;
  /** A video already picked from the device Gallery (the Audio page opens the Gallery first). It is loaded straight into the editor. */
  initialFile?: File | null;
}

type UploadStage =
  | 'idle'
  | 'validating'
  | 'uploading'
  | 'uploading_assets'
  | 'saving_metadata'
  | 'success'
  | 'upload_failed';

export function ReelUploadModal({ isOpen, onClose, onUploaded, audio, initialFile }: ReelUploadModalProps) {
  const { firebaseUser, profile, openAuthModal } = useAuth();
  const toast = useToast();
  const [errorRetryable, setErrorRetryable] = useState(true);

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<VideoInspectionResult | null>(null);
  const [customThumbFile, setCustomThumbFile] = useState<File | null>(null);
  const [captionsFile, setCaptionsFile] = useState<File | null>(null);

  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [description, setDescription] = useState('');
  const [hashtagsRaw, setHashtagsRaw] = useState('');
  const [soundName, setSoundName] = useState('Original Audio');
  const [category, setCategory] = useState<DiscoveryCategory>('Entertainment');
  const [visibility, setVisibility] = useState<'public' | 'followers' | 'only_me'>('public');

  const [stage, setStage] = useState<UploadStage>('idle');
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastIntendedDraft, setLastIntendedDraft] = useState(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const videoPreviewUrl = useMemo(() => (videoFile ? URL.createObjectURL(videoFile) : null), [videoFile]);
  const thumbPreviewUrl = useMemo(
    () => (customThumbFile ? URL.createObjectURL(customThumbFile) : null),
    [customThumbFile]
  );

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  useEffect(() => {
    return () => {
      if (thumbPreviewUrl) URL.revokeObjectURL(thumbPreviewUrl);
    };
  }, [thumbPreviewUrl]);

  // ---- Editor state (UI only; the upload pipeline below is unchanged) ----
  const [panel, setPanel] = useState<'none' | 'trim' | 'cover' | 'details'>('none');
  const [trim, setTrim] = useState<{ start: number; end: number }>({ start: 0, end: 0 });
  const [frames, setFrames] = useState<string[]>([]);
  const [playing, setPlaying] = useState(false);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const selectVideoRef = useRef<(f: File | null) => void>(() => {});

  // A video chosen from the Gallery before the editor opened.
  useEffect(() => {
    if (isOpen && initialFile) selectVideoRef.current(initialFile);
  }, [isOpen, initialFile]);

  // Filmstrip for the trim bar (client-side only, best effort).
  useEffect(() => {
    setFrames([]);
    if (!videoPreviewUrl || !inspection?.durationSeconds) return;
    let cancelled = false;
    const dur = inspection.durationSeconds;
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = videoPreviewUrl;
    const canvas = document.createElement('canvas');
    canvas.width = 56;
    canvas.height = 100;
    const ctx = canvas.getContext('2d');
    const N = 9;
    const out: string[] = [];
    const seekTo = (t: number) =>
      new Promise<void>((resolve, reject) => {
        const to = window.setTimeout(() => reject(new Error('seek timeout')), 3000);
        v.onseeked = () => {
          window.clearTimeout(to);
          resolve();
        };
        v.currentTime = t;
      });
    (async () => {
      try {
        await new Promise<void>((resolve, reject) => {
          v.onloadeddata = () => resolve();
          v.onerror = () => reject(new Error('load'));
        });
        for (let i = 0; i < N && !cancelled; i++) {
          await seekTo((dur * (i + 0.5)) / N);
          if (!ctx) break;
          const vw = v.videoWidth || 1;
          const vh = v.videoHeight || 1;
          const scale = Math.max(canvas.width / vw, canvas.height / vh);
          ctx.drawImage(v, (canvas.width - vw * scale) / 2, (canvas.height - vh * scale) / 2, vw * scale, vh * scale);
          out.push(canvas.toDataURL('image/jpeg', 0.55));
        }
        if (!cancelled) setFrames(out);
      } catch {
        if (!cancelled) setFrames([]);
      }
    })();
    return () => {
      cancelled = true;
      v.removeAttribute('src');
      v.load();
    };
  }, [videoPreviewUrl, inspection?.durationSeconds]);

  if (!isOpen) return null;

  const isVerifiedAccount = Boolean(
    firebaseUser &&
      (firebaseUser.emailVerified || firebaseUser.providerData.some((p) => p.providerId === 'google.com'))
  );

  const resetAll = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setVideoFile(null);
    setInspection(null);
    setCustomThumbFile(null);
    setCaptionsFile(null);
    setTitle('');
    setCaption('');
    setDescription('');
    setHashtagsRaw('');
    setSoundName('Original Audio');
    setCategory('Entertainment');
    setVisibility('public');
    setStage('idle');
    setProgressPct(0);
    setErrorMsg(null);
    setPanel('none');
    setTrim({ start: 0, end: 0 });
    setPlaying(false);
  };

  const handleVideoSelected = async (file: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    setStage('validating');
    setCustomThumbFile(null);
    try {
      const result = await inspectAndValidateVideo(file);
      setVideoFile(file);
      setInspection(result);
      setTrim({ start: 0, end: result.durationSeconds || 0 });
      setPlaying(false);
      setStage('idle');
    } catch (err: any) {
      setVideoFile(null);
      setInspection(null);
      setStage('upload_failed');
      setErrorMsg(err?.message || 'Could not validate selected video.');
    }
  };

  selectVideoRef.current = handleVideoSelected;
  const totalDur = inspection?.durationSeconds || 0;
  const isTrimmed = totalDur > 0 && trim.end > 0 && (trim.start > 0.05 || trim.end < totalDur - 0.05);

  const handleUploadSubmit = async (asDraft: boolean) => {
    if (['validating', 'uploading', 'uploading_assets', 'saving_metadata'].includes(stage)) {
      return; // Duplicate upload guard
    }
    if (!firebaseUser || !profile) {
      openAuthModal('Sign in to upload Reels to BANA.');
      return;
    }
    if (!isVerifiedAccount) {
      setErrorMsg('Please verify your email address before uploading videos.');
      setStage('upload_failed');
      return;
    }
    if (!videoFile || !inspection) {
      setErrorMsg('Select a valid MP4, WebM, or MOV video file first.');
      setStage('upload_failed');
      return;
    }

    setLastIntendedDraft(asDraft);
    setErrorMsg(null);
    setProgressPct(0);
    setStage('uploading');

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg('You are offline. Connect to the internet and try again. Nothing was uploaded.');
      setStage('upload_failed');
      return;
    }
    if (isDuplicateUpload(fileFingerprint(videoFile))) {
      setErrorMsg('This video is already being uploaded. Please wait for it to finish.');
      return;
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    let failedPhase: 'upload' | 'metadata' = 'upload';
    const taskId = startUploadTask({
      kind: 'reel',
      fileName: videoFile.name,
      fingerprint: fileFingerprint(videoFile),
      retry: () => {
        void handleUploadSubmit(asDraft);
      },
      cancel: () => controller.abort(),
    });
    // Continue in the background: close the form and show Home with the top progress bar.
    if (!asDraft) {
      onClose();
      window.dispatchEvent(new Event('bana:upload-started'));
    }

    try {
      const safeName = videoFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      // Preserves original quality & computes client-side SHA-256 checksum
      const uploadedVideo = await uploadMediaWithMetadata(
        `reels/${firebaseUser.uid}/reel_${Date.now()}_${safeName}`,
        videoFile,
        {
          ownerUid: firebaseUser.uid,
          contentType: inspection.mimeType,
          durationSeconds: inspection.durationSeconds,
          width: inspection.width,
          height: inspection.height,
          onProgress: (p: number) => {
            setProgressPct(p);
            updateUploadTask(taskId, { pct: p });
          },
          abortSignal: controller.signal,
          queueBackup: true,
        }
      );

      setStage('uploading_assets');
      updateUploadTask(taskId, { status: 'processing', pct: 100 });
      let thumbnailUrl = '';
      const thumbSource = customThumbFile || (await extractVideoThumbnail(videoFile));
      if (thumbSource) {
        const compressedThumb = await compressImageFile(thumbSource, 1080, 0.84);
        thumbnailUrl = await uploadMediaWithProgress(
          `reels/${firebaseUser.uid}/thumb_${Date.now()}.jpg`,
          compressedThumb,
          undefined,
          'image/jpeg'
        ).catch(() => '');
      }

      let captionsVttUrl = '';
      if (captionsFile) {
        captionsVttUrl = await uploadMediaWithProgress(
          `reels/${firebaseUser.uid}/captions_${Date.now()}.vtt`,
          captionsFile,
          undefined,
          'text/vtt'
        ).catch(() => '');
      }

      setStage('saving_metadata');
      failedPhase = 'metadata';
      updateUploadTask(taskId, { status: 'processing', pct: 100 });
      const hashtags = hashtagsRaw
        .split(/[\s,]+/)
        .map((s) => s.trim().replace(/^#/, ''))
        .filter(Boolean)
        .slice(0, 10);

      const reelRef = await addDoc(collection(db, 'reels'), {
        authorId: firebaseUser.uid,
        authorUsername: profile.username,
        authorName: profile.displayName,
        authorAvatar: profile.avatarUrl || '',
        authorVerified: Boolean(profile.isVerified),
        title: title.trim().slice(0, 120),
        videoUrl: uploadedVideo.url,
        thumbnailUrl,
        captionsVttUrl,
        mediaAssetId: uploadedVideo.assetId,
        storageProvider: uploadedVideo.providerId,
        objectKey: uploadedVideo.objectKey,
        checksumSha256: uploadedVideo.checksumSha256,
        aspectRatio: inspection.aspectRatio,
        durationSeconds: inspection.durationSeconds,
        fileSizeBytes: inspection.sizeBytes,
        mimeType: inspection.mimeType,
        processingStatus: uploadedVideo.backupJobId ? 'backup_pending' : 'ready',
        caption: caption.trim().slice(0, 2000),
        description: description.trim().slice(0, 2000),
        category,
        soundName: audio ? audio.title : soundName.trim() || 'Original Audio',
        ...(audio ? { audioId: audio.id, audioSourceUrl: audio.sourceUrl } : {}),
        hashtags,
        ...(isTrimmed ? { trimStartSeconds: Number(trim.start.toFixed(2)), trimEndSeconds: Number(trim.end.toFixed(2)) } : {}),
        visibility,
        status: asDraft ? 'draft' : 'active',
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        savesCount: 0,
        viewsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Backlink mediaAsset -> reels doc ID for automatic backup & one-click recovery updates
      await updateDoc(doc(db, 'mediaAssets', uploadedVideo.assetId), {
        sourceDocId: reelRef.id,
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      setStage('success');
      completeUploadTask(taskId, { announce: !asDraft });
      toast.success(asDraft ? 'Reel saved to Drafts.' : 'Reel published to BANA Reels.');
      onUploaded?.();
      window.setTimeout(() => {
        abortControllerRef.current = null;
        resetAll();
        if (asDraft) onClose();
      }, 900);
    } catch (err: any) {
      logFirestoreError(err, OperationType.CREATE, 'reels');
      const info = classifyUploadError(err, { stage: failedPhase });
      if (info.code === 'UPL_UNKNOWN_001') info.description = formatFirebaseErrorMessage(err);
      const msg = uploadErrorToText(info);
      if (controller.signal.aborted) {
        dismissUploadTask(taskId);
        setErrorMsg('Upload cancelled.');
        setStage('upload_failed');
      } else {
        failUploadTask(taskId, msg, { retryable: info.retryable });
        setErrorRetryable(info.retryable);
        setErrorMsg(msg);
        setStage('upload_failed');
        toast.error(info.title);
      }
    } finally {
      abortControllerRef.current = null;
    }
  };

  const busy = ['validating', 'uploading', 'uploading_assets', 'saving_metadata'].includes(stage);
  const canSubmit = !busy && Boolean(videoFile) && Boolean(inspection);

  const stageLabel =
    stage === 'validating'
      ? 'Inspecting video...'
      : stage === 'uploading'
      ? 'Uploading video'
      : stage === 'uploading_assets'
      ? 'Uploading thumbnail & captions...'
      : 'Publishing...';

  const MIN_TRIM = Math.min(1, totalDur || 1);

  const togglePlay = () => {
    const v = previewVideoRef.current;
    if (!v) return;
    if (v.paused) {
      if (trim.end > 0 && (v.currentTime < trim.start || v.currentTime >= trim.end - 0.05)) v.currentTime = trim.start;
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const onPreviewTime = () => {
    const v = previewVideoRef.current;
    if (!v || !(trim.end > 0)) return;
    if (v.currentTime >= trim.end - 0.05 || v.currentTime < trim.start - 0.2) v.currentTime = trim.start;
  };

  const syncAudio = (action: 'play' | 'pause' | 'seek') => {
    const a = audioPreviewRef.current;
    const v = previewVideoRef.current;
    if (!a || !v) return;
    try {
      if (Math.abs(a.currentTime - v.currentTime) > 0.3) a.currentTime = v.currentTime;
    } catch {
      /* not seekable yet */
    }
    if (action === 'play') void a.play().catch(() => {});
    else if (action === 'pause') a.pause();
  };

  const dragHandle = (which: 'start' | 'end') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const el = stripRef.current;
      if (!el || !totalDur) return;
      const rect = el.getBoundingClientRect();
      const t = Math.min(totalDur, Math.max(0, ((e.clientX - rect.left) / rect.width) * totalDur));
      setTrim((prev) => {
        const next =
          which === 'start'
            ? { start: Math.min(t, prev.end - MIN_TRIM), end: prev.end }
            : { start: prev.start, end: Math.max(t, prev.start + MIN_TRIM) };
        next.start = Math.max(0, next.start);
        next.end = Math.min(totalDur, next.end);
        const v = previewVideoRef.current;
        if (v) v.currentTime = which === 'start' ? next.start : Math.max(next.start, next.end - 0.3);
        return next;
      });
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    },
  });

  const railBtn = (id: 'trim' | 'cover' | 'details', label: string, Icon: React.ComponentType<{ className?: string }>) => {
    const active = panel === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => setPanel(active ? 'none' : id)}
        aria-pressed={active}
        className="flex flex-col items-center gap-1 text-[11px] font-semibold"
      >
        <span
          className={`h-11 w-11 rounded-full flex items-center justify-center transition-colors ${
            active ? 'bg-brand-solid text-white' : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-100'
          }`}
        >
          <Icon className="w-5 h-5" />
        </span>
        <span className={active ? 'text-brand' : 'text-neutral-600 dark:text-neutral-400'}>{label}</span>
      </button>
    );
  };

  const startPct = totalDur ? (trim.start / totalDur) * 100 : 0;
  const endPct = totalDur ? (trim.end / totalDur) * 100 : 100;

  return (
    <ModalShell
      icon={Film}
      title="New Reel"
      subtitle="Edit, add a caption and share · MP4, WebM or MOV · up to 150 MB"
      onClose={() => {
        // Closing during an upload keeps it running; progress stays visible in the upload status card.
        if (busy) toast.info('Upload continues in the background. Keep BANA open until it finishes.');
        onClose();
      }}
      closeLabel="Close upload modal"
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              resetAll();
              onClose();
            }}
            className={`${btnSecondary} mr-auto`}
          >
            Cancel
          </button>
          <button type="button" disabled={!canSubmit} onClick={() => handleUploadSubmit(true)} className={btnSecondary}>
            Save Draft
          </button>
          <button type="button" disabled={!canSubmit} onClick={() => handleUploadSubmit(false)} className={btnPrimary}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Publish Reel
          </button>
        </>
      }
    >
      {!isVerifiedAccount && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-300">
          Verify your email address before uploading Reels.
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="whitespace-pre-line">{errorMsg}</span>
          </div>
          {videoFile && inspection && errorRetryable && (
            <button
              type="button"
              onClick={() => handleUploadSubmit(lastIntendedDraft)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 text-white font-semibold shrink-0"
            >
              <RotateCcw className="w-3 h-3" /> Retry
            </button>
          )}
        </div>
      )}

      {stage === 'success' && (
        <div className="rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-900 p-3 text-xs font-medium text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Video uploaded with SHA-256 checksum &amp; queued for backup.</span>
        </div>
      )}

      {/* 1. Media preview + tool rail */}
      {videoPreviewUrl ? (
        <div className="space-y-3">
          <div className="flex items-start justify-center gap-4">
            <div className="relative aspect-[9/16] h-[min(44vh,340px)] rounded-2xl bg-black overflow-hidden shadow-md">
              <video
                ref={previewVideoRef}
                src={videoPreviewUrl}
                poster={thumbPreviewUrl || undefined}
                playsInline
                muted={Boolean(audio)}
                onClick={togglePlay}
                onTimeUpdate={onPreviewTime}
                onPlay={() => {
                  setPlaying(true);
                  syncAudio('play');
                }}
                onPause={() => {
                  setPlaying(false);
                  syncAudio('pause');
                }}
                onSeeked={() => syncAudio('seek')}
                className="w-full h-full object-contain"
              />
              {audio && <audio ref={audioPreviewRef} src={audio.sourceUrl} preload="auto" className="hidden" />}
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause preview' : 'Play preview'}
                className={`absolute inset-0 flex items-center justify-center transition-opacity ${playing ? 'opacity-0 hover:opacity-100' : 'opacity-100'}`}
              >
                <span className="h-14 w-14 rounded-full bg-black/55 backdrop-blur-sm text-white flex items-center justify-center">
                  {playing ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6 ml-0.5 fill-current" />}
                </span>
              </button>
              <div className="absolute left-2 right-2 bottom-2 flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-sm px-2.5 py-1.5 text-white text-[11px] font-semibold pointer-events-none">
                <Music2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{audio ? audio.title : soundName.trim() || 'Original Audio'}</span>
              </div>
            </div>
            <div className="flex flex-col gap-4 pt-1">
              {railBtn('trim', 'Trim', Scissors)}
              {railBtn('cover', 'Cover', ImageIcon)}
              {railBtn('details', 'Details', SlidersHorizontal)}
            </div>
          </div>

          {inspection && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-neutral-600 dark:text-neutral-400 flex flex-wrap items-center justify-center gap-2 font-mono tabular-nums">
                <span>{inspection.aspectRatio}</span>
                <span>·</span>
                <span>
                  {inspection.width}×{inspection.height}
                </span>
                <span>·</span>
                <span>{formatDurationClock(inspection.durationSeconds)}</span>
                <span>·</span>
                <span>{(inspection.sizeBytes / (1024 * 1024)).toFixed(1)} MB</span>
              </div>
              {FIREBASE_PLAN_MODE === 'spark' && inspection.sizeBytes > SPARK_RECOMMENDED_VIDEO_MB * 1024 * 1024 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl px-2.5 py-1.5 text-center">
                  Original resolution preserved ({(inspection.sizeBytes / (1024 * 1024)).toFixed(1)} MB). Ensure Cloudflare R2 / primary bucket has quota capacity.
                </p>
              )}
            </div>
          )}

          {/* Trim */}
          {panel === 'trim' && inspection && (
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 p-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <Scissors className="w-4 h-4 text-brand" /> Trim
                </span>
                <span className="font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                  {formatDurationClock(trim.start)} – {formatDurationClock(trim.end)} · {formatDurationClock(Math.max(0, trim.end - trim.start))}
                </span>
              </div>
              <div ref={stripRef} className="relative h-14 rounded-xl overflow-hidden bg-neutral-300 dark:bg-neutral-800 select-none touch-none">
                <div className="absolute inset-0 flex">
                  {frames.map((f, i) => (
                    <div key={i} className="flex-1 bg-cover bg-center" style={{ backgroundImage: `url(${f})` }} />
                  ))}
                </div>
                <div className="absolute inset-y-0 left-0 bg-black/55 pointer-events-none" style={{ width: `${startPct}%` }} />
                <div className="absolute inset-y-0 right-0 bg-black/55 pointer-events-none" style={{ width: `${100 - endPct}%` }} />
                <div
                  className="absolute inset-y-0 border-y-2 border-brand pointer-events-none"
                  style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
                />
                <button
                  type="button"
                  aria-label="Trim start"
                  {...dragHandle('start')}
                  className="absolute inset-y-0 w-4 -ml-2 bg-brand-solid rounded-md cursor-ew-resize touch-none flex items-center justify-center"
                  style={{ left: `${startPct}%` }}
                >
                  <span className="h-5 w-0.5 rounded bg-white" />
                </button>
                <button
                  type="button"
                  aria-label="Trim end"
                  {...dragHandle('end')}
                  className="absolute inset-y-0 w-4 -ml-2 bg-brand-solid rounded-md cursor-ew-resize touch-none flex items-center justify-center"
                  style={{ left: `${endPct}%` }}
                >
                  <span className="h-5 w-0.5 rounded bg-white" />
                </button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-neutral-500">
                <span>Drag the blue handles. Viewers see only the selected part.</span>
                {isTrimmed && (
                  <button type="button" onClick={() => setTrim({ start: 0, end: totalDur })} className="font-semibold text-brand">
                    Reset
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Cover + replace video */}
          {panel === 'cover' && (
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className={`${btnSecondary} !min-h-[40px] !text-xs cursor-pointer`}>
                  <Upload className="w-4 h-4" />
                  Change Video
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime"
                    onChange={(e) => handleVideoSelected(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
                <label className={`${btnSecondary} !min-h-[40px] !text-xs cursor-pointer`}>
                  <ImageIcon className="w-4 h-4" />
                  {customThumbFile ? 'Change Cover' : 'Custom Cover'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setCustomThumbFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    if (!previewVideoRef.current) return;
                    const frame = await captureFrameFromVideoElement(previewVideoRef.current);
                    if (frame) {
                      setCustomThumbFile(frame);
                      toast.info('Thumbnail captured from current video frame.');
                    }
                  }}
                  className={`${btnSecondary} !min-h-[40px] !text-xs`}
                >
                  <Camera className="w-4 h-4" />
                  Use Frame
                </button>
              </div>
              {thumbPreviewUrl && (
                <div className="flex items-center gap-3 p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900">
                  <img src={thumbPreviewUrl} alt="Selected thumbnail" className="h-12 w-9 rounded-lg object-cover" />
                  <div className="flex-1 min-w-0 text-xs">
                    <p className="font-semibold truncate">Custom Cover Selected</p>
                    <p className="text-neutral-500">Ready for upload</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCustomThumbFile(null)}
                    aria-label="Remove custom cover"
                    className="h-9 w-9 flex items-center justify-center text-neutral-500 hover:text-brand"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <Dropzone
          title="Select Video File"
          hint="MP4, WebM or MOV · up to 150 MB"
          accept="video/mp4,video/webm,video/quicktime"
          onPick={(picked) => handleVideoSelected(picked[0] || null)}
        />
      )}

      {/* 2. Caption + audience (always visible) */}
      <Field label="Caption">
        <textarea
          rows={2}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Add caption…"
          className={textareaCls}
        />
      </Field>
      <Field label="Audience">
        <select
          value={visibility}
          onChange={(e) => setVisibility(e.target.value as 'public' | 'followers' | 'only_me')}
          className={inputCls}
        >
          <option value="public">Public (Everyone)</option>
          <option value="followers">Followers Only</option>
          <option value="only_me">Only Me</option>
        </select>
      </Field>

      {/* 3. Details (kept in the DOM so nothing is lost; opened from the Details tool) */}
      <div className={`${panel === 'details' || !videoPreviewUrl ? '' : 'hidden'} space-y-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 p-3.5`}>
        <Field label="Video Title">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Give your Reel a clear title..."
            maxLength={120}
            className={inputCls}
          />
        </Field>
        <Field label="Description" hint="Optional">
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Add context, gear notes, or credits..."
            className={textareaCls}
          />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Hashtags">
            <input
              type="text"
              value={hashtagsRaw}
              onChange={(e) => setHashtagsRaw(e.target.value)}
              placeholder="#dhaka #tech #bana"
              className={inputCls}
            />
          </Field>
          {audio ? (
            <Field label="Audio / Sound Name">
              <div className="flex items-center gap-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 py-2.5 text-sm">
                <Music2 className="w-4 h-4 text-brand shrink-0" />
                <span className="min-w-0 flex-1 truncate font-medium">{audio.title}</span>
              </div>
            </Field>
          ) : (
            <Field label="Audio / Sound Name">
              <input
                type="text"
                value={soundName}
                onChange={(e) => setSoundName(e.target.value)}
                placeholder="Original Audio"
                className={inputCls}
              />
            </Field>
          )}
          <Field label="Discovery Category">
            <select value={category} onChange={(e) => setCategory(e.target.value as DiscoveryCategory)} className={inputCls}>
              {DISCOVERY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <Subtitles className="w-4 h-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
            <span className="truncate">{captionsFile ? `Captions: ${captionsFile.name}` : 'Optional Closed Captions (.vtt)'}</span>
          </div>
          <label className={`${btnSecondary} !min-h-[40px] !text-xs shrink-0 cursor-pointer`}>
            {captionsFile ? 'Replace' : 'Attach .vtt'}
            <input type="file" accept=".vtt,text/vtt" onChange={(e) => setCaptionsFile(e.target.files?.[0] || null)} className="hidden" />
          </label>
        </div>
      </div>

      {busy && (
        <ProgressBar pct={progressPct} label={stage === 'uploading' ? `${stageLabel} (${progressPct}%)` : stageLabel} />
      )}
    </ModalShell>
  );
}
