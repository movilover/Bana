import { fetchCloudinarySettings, uploadViaCloudinary } from '@/src/lib/cloudinary/service';
import { shouldUseCloudinary, validateCloudinarySettings } from '@/src/lib/cloudinary/settings';
import {
  checkAudioLimits,
  classifyRouteError,
  fetchMediaRouting,
  getActiveRoute,
  isBackupCompatible,
  isFallbackAllowed,
  resolveRouteType,
  type ActiveRoute,
  type RouteProviderId,
} from '@/src/lib/mediaRouting';
import { getAuth } from 'firebase/auth';
import { fetchStorageProviders, uploadToMultiCloudStorage } from '@/src/lib/storage/storageManager';
import type { MediaAssetRecord, MediaCategory, StorageProviderId } from '@/src/types/storage';

const BLOCKED_EXTENSIONS = ['.exe', '.bat', '.cmd', '.sh', '.msi', '.dll', '.js', '.vbs', '.scr', '.apk'];

export function isSafeFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return !BLOCKED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export async function compressImageFile(
  file: File,
  maxWidth = 1600,
  quality = 0.82
): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const compressed = new File([blob], file.name.replace(/\.\w+$/, '.jpg'), {
            type: 'image/jpeg',
            lastModified: Date.now(),
          });
          resolve(compressed.size < file.size ? compressed : file);
        },
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export async function extractVideoThumbnail(file: File): Promise<File | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const url = URL.createObjectURL(file);

    const cleanup = () => URL.revokeObjectURL(url);

    video.onloadeddata = () => {
      video.currentTime = Math.min(1, video.duration / 2 || 0.2);
    };

    video.onseeked = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 720;
        canvas.height = video.videoHeight || 1280;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          resolve(null);
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            cleanup();
            if (!blob) {
              resolve(null);
              return;
            }
            resolve(new File([blob], `thumb_${Date.now()}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.78
        );
      } catch {
        cleanup();
        resolve(null);
      }
    };

    video.onerror = () => {
      cleanup();
      resolve(null);
    };

    video.src = url;
  });
}

function inferCategoryAndCollection(path: string, mimeType: string): {
  mediaCategory: MediaCategory;
  sourceCollection: MediaAssetRecord['sourceCollection'];
} {
  const lower = path.toLowerCase();
  if (lower.startsWith('reels/')) {
    if (lower.includes('thumb_')) return { mediaCategory: 'thumbnail', sourceCollection: 'reels' };
    if (lower.includes('captions_')) return { mediaCategory: 'captions', sourceCollection: 'reels' };
    return { mediaCategory: 'reel', sourceCollection: 'reels' };
  }
  if (lower.startsWith('stories/')) return { mediaCategory: 'story', sourceCollection: 'stories' };
  if (lower.startsWith('voice/')) return { mediaCategory: 'voice', sourceCollection: 'voiceComments' };
  if (lower.startsWith('posts/')) {
    return {
      mediaCategory: mimeType.startsWith('video/') ? 'post_video' : 'image',
      sourceCollection: 'posts',
    };
  }
  if (lower.startsWith('messages/') || lower.startsWith('chats/')) {
    return { mediaCategory: mimeType.startsWith('audio/') ? 'voice' : 'other', sourceCollection: 'messages' };
  }
  if (lower.startsWith('marketplace/') || lower.startsWith('products/')) {
    return { mediaCategory: 'image', sourceCollection: 'marketplaceListings' };
  }
  if (lower.startsWith('communities/')) return { mediaCategory: 'image', sourceCollection: 'communities' };
  if (lower.startsWith('ads/')) return { mediaCategory: 'image', sourceCollection: 'adCreatives' };
  if (lower.startsWith('users/') || lower.startsWith('profiles/')) {
    return { mediaCategory: 'image', sourceCollection: 'users' };
  }
  return {
    mediaCategory: mimeType.startsWith('video/') ? 'post_video' : mimeType.startsWith('image/') ? 'image' : 'other',
    sourceCollection: 'other',
  };
}

export interface UploadedMediaResult {
  url: string;
  assetId: string;
  checksumSha256: string;
  providerId: StorageProviderId;
  objectKey: string;
  backupJobId?: string;
}

function routeConfigError(message: string): Error {
  const e = new Error(message) as Error & { code?: string };
  e.code = 'BANA_ROUTE_CONFIG';
  return e;
}

/**
 * Media Routing path (admin chose a provider for this media type in Admin -> Media & Storage).
 * - Uploads to the chosen primary provider only.
 * - If the admin switched Auto-fallback on AND the failure is transient (not credentials / permission / config),
 *   it checks that the backup provider can accept the file and uploads there instead. The asset row records
 *   routeType, fallbackUsed, fallbackFrom and the reason (no secrets).
 * - If the backup fails as well, the upload fails (no fake success). Old media URLs are never touched.
 */
async function uploadViaRoute(args: {
  active: ActiveRoute;
  path: string;
  file: Blob | File;
  mimeType: string;
  uid: string;
  inferred: ReturnType<typeof inferCategoryAndCollection>;
  opts?: Parameters<typeof uploadMediaWithMetadata>[2];
}): Promise<UploadedMediaResult> {
  const { active, path, file, mimeType, uid, inferred, opts } = args;
  const providers = await fetchStorageProviders();
  const usable = (id: string) => {
    const c = providers.find((p) => p.providerId === id);
    return c && c.enabled && (!c.requiresBilling || c.billingApproved) ? c : null;
  };

  const attempt = async (
    providerId: RouteProviderId,
    backupId: RouteProviderId | '',
    fallbackFrom?: { id: RouteProviderId; reason: string }
  ): Promise<UploadedMediaResult> => {
    const extraFields: Record<string, unknown> = {
      routeType: active.type,
      routedBy: 'mediaRouting',
      ...(fallbackFrom ? { fallbackUsed: true, fallbackFrom: fallbackFrom.id, fallbackReason: fallbackFrom.reason.slice(0, 160) } : {}),
    };
    const backupCfg = backupId ? usable(backupId) : null;

    if (providerId === 'cloudinary') {
      const cloudinary = await fetchCloudinarySettings();
      if (!cloudinary.enabled || validateCloudinarySettings(cloudinary).length > 0) {
        throw routeConfigError('Cloudinary is selected for this media type but is not configured or enabled in Admin.');
      }
      const { assetId, result } = await uploadViaCloudinary({
        settings: cloudinary,
        ownerUid: uid,
        objectKey: path,
        file,
        mimeType,
        mediaCategory: inferred.mediaCategory,
        sourceCollection: inferred.sourceCollection,
        durationSeconds: opts?.durationSeconds,
        width: opts?.width,
        height: opts?.height,
        onProgress: opts?.onProgress,
        abortSignal: opts?.abortSignal,
        backupProviderId: backupCfg?.providerId,
        extraFields,
      });
      return {
        url: result.secureUrl,
        assetId,
        checksumSha256: '',
        providerId: 'cloudinary' as unknown as StorageProviderId,
        objectKey: result.publicId || path,
      };
    }

    const cfg = usable(providerId);
    if (!cfg) throw routeConfigError(`The selected provider (${providerId}) is not enabled or configured in Admin -> Storage & Recovery.`);
    const res = await uploadToMultiCloudStorage({
      ownerUid: uid,
      objectKey: path,
      file,
      mimeType,
      mediaCategory: inferred.mediaCategory,
      sourceCollection: inferred.sourceCollection,
      durationSeconds: opts?.durationSeconds,
      width: opts?.width,
      height: opts?.height,
      onProgress: opts?.onProgress,
      abortSignal: opts?.abortSignal,
      queueBackup: opts?.queueBackup,
      overrideProviderConfig: cfg,
      overrideBackup: backupCfg,
      extraFields,
    });
    return {
      url: res.metadata.url,
      assetId: res.assetId,
      checksumSha256: res.checksumSha256,
      providerId: res.metadata.providerId,
      objectKey: res.metadata.objectKey,
      backupJobId: res.backupJobId,
    };
  };

  const primaryId = active.rule.primary as RouteProviderId;
  const backupId = active.rule.backup as RouteProviderId | '';
  try {
    return await attempt(primaryId, backupId);
  } catch (primaryErr) {
    if (classifyRouteError(primaryErr) === 'cancelled') throw primaryErr;
    if (!active.autoFallback || !backupId || !isFallbackAllowed(primaryErr)) throw primaryErr;
    const compat = isBackupCompatible(backupId, file.size);
    if (!compat.ok) throw primaryErr;
    try {
      return await attempt(backupId, '', {
        id: primaryId,
        reason: String((primaryErr as Error)?.message || 'primary upload failed'),
      });
    } catch (backupErr) {
      if (classifyRouteError(backupErr) === 'cancelled') throw backupErr;
      const both = new Error('Upload failed: the primary provider and the backup provider both failed.') as Error & { cause?: unknown };
      both.cause = { primary: primaryErr, backup: backupErr };
      throw both;
    }
  }
}

export async function uploadMediaWithMetadata(
  path: string,
  file: Blob | File,
  opts?: {
    onProgress?: (pct: number) => void;
    contentType?: string;
    ownerUid?: string;
    durationSeconds?: number;
    width?: number;
    height?: number;
    abortSignal?: AbortSignal;
    queueBackup?: boolean;
  }
): Promise<UploadedMediaResult> {
  if (file instanceof File && !isSafeFileName(file.name)) {
    throw new Error('File type is blocked for security reasons.');
  }

  const uid = opts?.ownerUid || getAuth().currentUser?.uid || '';
  if (!uid) {
    throw new Error('Authentication required before uploading media.');
  }

  const mimeType =
    opts?.contentType ||
    (file instanceof File ? file.type : 'application/octet-stream') ||
    'application/octet-stream';
  const inferred = inferCategoryAndCollection(path, mimeType);

  // Admin-controlled audio limits (Media Routing). Unset (default) = no extra limit.
  if (resolveRouteType(path, mimeType) === 'audio') {
    const routingForAudio = await fetchMediaRouting();
    const audioProblem = checkAudioLimits(routingForAudio, mimeType, file.size);
    if (audioProblem) throw new Error(audioProblem);
  }

  // Media Routing (Admin -> Media & Storage): when the admin switched a route on for this media type, only that route is used.
  const routing = await fetchMediaRouting();
  const activeRoute = getActiveRoute(routing, path, mimeType);
  if (activeRoute) {
    return uploadViaRoute({ active: activeRoute, path, file, mimeType, uid, inferred, opts });
  }

  // Optional Cloudinary path: only for content types the admin switched on. If it is off, not configured,
  // or fails for any reason other than the user cancelling, the existing multi-cloud system below handles the file.
  const cloudinary = await fetchCloudinarySettings();
  let cloudinaryError: unknown = null;
  if (shouldUseCloudinary(cloudinary, path, mimeType)) {
    try {
      const { assetId, result } = await uploadViaCloudinary({
        settings: cloudinary,
        ownerUid: uid,
        objectKey: path,
        file,
        mimeType,
        mediaCategory: inferred.mediaCategory,
        sourceCollection: inferred.sourceCollection,
        durationSeconds: opts?.durationSeconds,
        width: opts?.width,
        height: opts?.height,
        onProgress: opts?.onProgress,
        abortSignal: opts?.abortSignal,
      });
      return {
        url: result.secureUrl,
        assetId,
        checksumSha256: '',
        providerId: 'cloudinary' as unknown as StorageProviderId,
        objectKey: result.publicId || path,
      };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') throw err;
      cloudinaryError = err;
      console.warn('[BANA] Cloudinary upload failed, using the existing upload system instead.');
    }
  }

  let res: Awaited<ReturnType<typeof uploadToMultiCloudStorage>>;
  try {
    res = await uploadToMultiCloudStorage({
    ownerUid: uid,
    objectKey: path,
    file,
    mimeType,
    mediaCategory: inferred.mediaCategory,
    sourceCollection: inferred.sourceCollection,
    durationSeconds: opts?.durationSeconds,
    width: opts?.width,
    height: opts?.height,
    onProgress: opts?.onProgress,
    abortSignal: opts?.abortSignal,
    queueBackup: opts?.queueBackup,
  });
  } catch (err) {
    // Both paths failed: report the Cloudinary problem (it was the intended path), keep the original as the cause.
    if (cloudinaryError) throw cloudinaryError;
    throw err;
  }

  return {
    url: res.metadata.url,
    assetId: res.assetId,
    checksumSha256: res.checksumSha256,
    providerId: res.metadata.providerId,
    objectKey: res.metadata.objectKey,
    backupJobId: res.backupJobId,
  };
}

/**
 * Unified upload helper routing ALL BANA uploads through Multi-Cloud Object Storage
 * (Cloudflare R2 / active Primary) — Firebase Cloud Storage is NOT used on Spark Plan.
 */
export async function uploadMediaWithProgress(
  path: string,
  file: Blob | File,
  onProgress?: (pct: number) => void,
  contentType?: string
): Promise<string> {
  const res = await uploadMediaWithMetadata(path, file, {
    onProgress,
    contentType,
  });
  return res.url;
}

export function formatCompactNumber(num: number | undefined): string {
  const n = Number(num || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatRelativeTime(ts: any): string {
  if (!ts) return 'Just now';
  const date = ts?.toDate ? ts.toDate() : new Date(ts);
  if (Number.isNaN(date.getTime())) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString();
}
