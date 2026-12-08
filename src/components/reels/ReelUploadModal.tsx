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
  Play,
  Pause,
  Scissors,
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
import { ReelTrimTimeline } from '@/src/components/reels/ReelTrimTimeline';
import { classifyUploadError, uploadErrorToText } from '@/src/lib/uploadErrors';
import { formatFirebaseErrorMessage, logFirestoreError, OperationType } from '@/src/lib/firebaseErrors';

interface ReelUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploaded?: () => void;
  /** "Use this audio": the new reel is made with this sound (see the Audio page). */
  audio?: { id: string; title: string; sourceUrl: string } | null;
  /** A video already picked from the device Gallery (Audio page "Use Audio"); it is loaded into the editor as soon as the modal opens. */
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
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [previewTime, setPreviewTime] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const selectVideoRef = useRef<(f: File | null) => void>(() => {});
  const consumedInitialRef = useRef<File | null>(null);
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

  // A video chosen in the Gallery before the editor opened: load it once (the selected audio stays in `audio`).
  useEffect(() => {
    if (isOpen && initialFile && consumedInitialRef.current !== initialFile) {
      consumedInitialRef.current = initialFile;
      selectVideoRef.current(initialFile);
    }
  }, [isOpen, initialFile]);

  if (!isOpen) return null;

  const isVerifiedAccount = Boolean(
    firebaseUser &&
      (firebaseUser.emailVerified || firebaseUser.providerData.some((p) => p.providerId === 'google.com'))
  );

  const isTrimmed = Boolean(inspection) && (trimStart > 0.05 || trimEnd < (inspection?.durationSeconds || 0) - 0.05);

  const resetAll = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setVideoFile(null);
    setInspection(null);
    setTrimStart(0);
    setTrimEnd(0);
    setPreviewTime(0);
    setPreviewPlaying(false);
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
      setTrimStart(0);
      setTrimEnd(result.durationSeconds);
      setPreviewTime(0);
      setStage('idle');
    } catch (err: any) {
      setVideoFile(null);
      setInspection(null);
      setStage('upload_failed');
      setErrorMsg(err?.message || 'Could not validate selected video.');
    }
  };

  selectVideoRef.current = (f) => {
    void handleVideoSelected(f);
  };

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
        ...(isTrimmed ? { trimStartSeconds: Math.round(trimStart * 10) / 10, trimEndSeconds: Math.round(trimEnd * 10) / 10 } : {}),
        hashtags,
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
        resetAll();
        onClose();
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

  return (
    <ModalShell
      icon={Film}
      title="New Reel"
      subtitle="Edit, add a caption and share"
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

      {/* 1. Reel editor: preview, selected audio, tools and trim */}
      <div className="space-y-3">
        {videoPreviewUrl && inspection ? (
          <div className="rounded-2xl bg-neutral-950 text-white p-3 space-y-3">
            <div className="flex gap-3">
              <div className="relative mx-auto w-[168px] sm:w-[190px] aspect-[9/16] max-h-[300px] rounded-xl overflow-hidden bg-black shrink-0">
                <video
                  ref={previewVideoRef}
                  src={videoPreviewUrl}
                  poster={thumbPreviewUrl || undefined}
                  playsInline
                  muted={Boolean(audio)}
                  onClick={() => {
                    const v = previewVideoRef.current;
                    if (!v) return;
                    if (v.paused) {
                      if (v.currentTime < trimStart || v.currentTime >= trimEnd) v.currentTime = trimStart;
                      void v.play();
                    } else v.pause();
                  }}
                  onPlay={() => {
                    setPreviewPlaying(true);
                    const a = previewAudioRef.current;
                    if (a && audio) {
                      try {
                        a.currentTime = previewVideoRef.current?.currentTime || 0;
                      } catch {
                        /* not seekable yet */
                      }
                      void a.play().catch(() => {});
                    }
                  }}
                  onPause={() => {
                    setPreviewPlaying(false);
                    previewAudioRef.current?.pause();
                  }}
                  onTimeUpdate={(e) => {
                    const v = e.currentTarget;
                    setPreviewTime(v.currentTime);
                    if (trimEnd > 0 && v.currentTime >= trimEnd) {
                      v.currentTime = trimStart;
                      if (previewAudioRef.current) previewAudioRef.current.currentTime = trimStart;
                    }
                  }}
                  className="w-full h-full object-contain bg-black cursor-pointer"
                />
                {audio && <audio ref={previewAudioRef} src={audio.sourceUrl} preload="auto" className="hidden" />}
                {!previewPlaying && (
                  <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="h-12 w-12 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center">
                      <Play className="w-6 h-6 fill-white ml-0.5" />
                    </span>
                  </span>
                )}
                {previewPlaying && (
                  <span className="absolute top-2 right-2 h-7 w-7 rounded-full bg-black/55 flex items-center justify-center pointer-events-none">
                    <Pause className="w-3.5 h-3.5 fill-white" />
                  </span>
                )}
                <span className="absolute left-2 bottom-2 right-2 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium pointer-events-none">
                  <Music2 className="w-3 h-3 shrink-0" />
                  <span className="truncate">{audio ? audio.title : soundName.trim() || 'Original Audio'}</span>
                </span>
              </div>

              {/* Tool rail */}
              <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                <div className="grid grid-cols-2 sm:grid-cols-1 gap-2">
                  <label className="flex items-center gap-2 h-10 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer">
                    <Upload className="w-4 h-4" /> Change video
                    <input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={(e) => handleVideoSelected(e.target.files?.[0] || null)} className="hidden" />
                  </label>
                  <label className="flex items-center gap-2 h-10 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer">
                    <ImageIcon className="w-4 h-4" /> {customThumbFile ? 'Change cover' : 'Custom cover'}
                    <input type="file" accept="image/*" onChange={(e) => setCustomThumbFile(e.target.files?.[0] || null)} className="hidden" />
                  </label>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!previewVideoRef.current) return;
                      const frame = await captureFrameFromVideoElement(previewVideoRef.current);
                      if (frame) {
                        setCustomThumbFile(frame);
                        toast.info('Cover captured from the current frame.');
                      }
                    }}
                    className="flex items-center gap-2 h-10 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold"
                  >
                    <Camera className="w-4 h-4" /> Use this frame
                  </button>
                  <button
                    type="button"
                    disabled={!isTrimmed}
                    onClick={() => {
                      setTrimStart(0);
                      setTrimEnd(inspection.durationSeconds);
                    }}
                    className="flex items-center gap-2 h-10 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold disabled:opacity-40"
                  >
                    <RotateCcw className="w-4 h-4" /> Reset trim
                  </button>
                </div>
                <div className="text-[11px] text-neutral-400 font-mono tabular-nums flex flex-wrap gap-x-2">
                  <span>{inspection.aspectRatio}</span>·<span>{inspection.width}×{inspection.height}</span>·<span>{(inspection.sizeBytes / (1024 * 1024)).toFixed(1)} MB</span>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-200">
                <Scissors className="w-3.5 h-3.5" /> Trim
                <span className="font-normal text-neutral-400">· viewers see only the selected part</span>
              </p>
              <ReelTrimTimeline
                videoUrl={videoPreviewUrl}
                duration={inspection.durationSeconds}
                start={trimStart}
                end={trimEnd || inspection.durationSeconds}
                current={previewTime}
                onChange={(a, b) => {
                  setTrimStart(a);
                  setTrimEnd(b);
                }}
                onSeek={(t) => {
                  if (previewVideoRef.current) previewVideoRef.current.currentTime = t;
                  setPreviewTime(t);
                }}
              />
            </div>

            {FIREBASE_PLAN_MODE === 'spark' &&
              inspection.sizeBytes > SPARK_RECOMMENDED_VIDEO_MB * 1024 * 1024 && (
                <p className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-800 rounded-xl px-2.5 py-1.5 text-center">
                  Original resolution preserved ({(inspection.sizeBytes / (1024 * 1024)).toFixed(1)} MB). Ensure Cloudflare R2 / primary bucket has quota capacity.
                </p>
              )}

            {thumbPreviewUrl && (
              <div className="flex items-center gap-3 p-2 rounded-xl bg-white/10">
                <img src={thumbPreviewUrl} alt="Selected thumbnail" className="h-12 w-9 rounded-lg object-cover" />
                <div className="flex-1 min-w-0 text-xs">
                  <p className="font-semibold truncate">Custom cover selected</p>
                  <p className="text-neutral-400">Ready for upload</p>
                </div>
                <button type="button" onClick={() => setCustomThumbFile(null)} aria-label="Remove custom cover" className="h-9 w-9 flex items-center justify-center text-neutral-300 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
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
      </div>

      {/* 2. Details */}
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

      <Field label="Caption">
        <textarea
          rows={3}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Write a hook or summary for viewers..."
          className={textareaCls}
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
          <Field label="Audio">
            <div className="flex items-center gap-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 py-2.5 text-sm">
              <Music2 className="w-4 h-4 text-brand shrink-0" />
              <span className="min-w-0 flex-1 truncate font-medium">{audio.title}</span>
              <span className="text-[11px] text-neutral-500 shrink-0">Your video will play this audio</span>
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
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as DiscoveryCategory)}
            className={inputCls}
          >
            {DISCOVERY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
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
      </div>

      {/* 3. Optional closed captions */}
      <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <Subtitles className="w-4 h-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
          <span className="truncate">
            {captionsFile ? `Captions: ${captionsFile.name}` : 'Optional Closed Captions (.vtt)'}
          </span>
        </div>
        <label className={`${btnSecondary} !min-h-[40px] !text-xs shrink-0 cursor-pointer`}>
          {captionsFile ? 'Replace' : 'Attach .vtt'}
          <input
            type="file"
            accept=".vtt,text/vtt"
            onChange={(e) => setCaptionsFile(e.target.files?.[0] || null)}
            className="hidden"
          />
        </label>
      </div>

      {busy && (
        <ProgressBar
          pct={progressPct}
          label={stage === 'uploading' ? `${stageLabel} (${progressPct}%)` : stageLabel}
        />
      )}
    </ModalShell>
  );
}
