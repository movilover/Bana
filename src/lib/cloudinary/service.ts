import { addDoc, collection, doc, getDoc, serverTimestamp } from 'firebase/firestore';
import { computeBlobSha256 } from '@/src/lib/storage/checksum';
import { db } from '@/src/firebase';
import {
  CLOUDINARY_SETTINGS_DOC,
  DEFAULT_CLOUDINARY_SETTINGS,
  normalizeCloudinarySettings,
  type CloudinarySettings,
} from './settings';
import { uploadToCloudinary, type CloudinaryUploadResult } from './upload';

let cache: { at: number; value: CloudinarySettings } | null = null;
const TTL_MS = 60 * 1000;

export function invalidateCloudinarySettingsCache() {
  cache = null;
}

/**
 * Reads the admin's Cloudinary settings (public values only). ANY problem (missing doc, offline, permission)
 * resolves to "disabled", which means the existing upload system is used. This can never block an upload.
 */
export async function fetchCloudinarySettings(): Promise<CloudinarySettings> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  let value = DEFAULT_CLOUDINARY_SETTINGS;
  try {
    const snap = await getDoc(doc(db, CLOUDINARY_SETTINGS_DOC.collection, CLOUDINARY_SETTINGS_DOC.id));
    if (snap.exists()) value = normalizeCloudinarySettings(snap.data());
  } catch {
    value = DEFAULT_CLOUDINARY_SETTINGS;
  }
  cache = { at: Date.now(), value };
  return value;
}

/**
 * Uploads through Cloudinary and records a `mediaAssets` row (same collection and rules the existing system uses),
 * so callers that later update the asset keep working. A backup copy is queued only when Media Routing names a backup provider.
 */
export async function uploadViaCloudinary(params: {
  settings: CloudinarySettings;
  ownerUid: string;
  objectKey: string;
  file: Blob | File;
  mimeType: string;
  mediaCategory: string;
  sourceCollection: string;
  durationSeconds?: number;
  width?: number;
  height?: number;
  onProgress?: (pct: number) => void;
  abortSignal?: AbortSignal;
  /** Media Routing: copy this asset to a backup storage provider afterwards (queued as a normal backup job). */
  backupProviderId?: string;
  /** Extra non-secret fields for the mediaAssets row (routing info). Core fields always win. */
  extraFields?: Record<string, unknown>;
}): Promise<{ assetId: string; result: CloudinaryUploadResult }> {
  const result = await uploadToCloudinary(params.settings, params.file, {
    onProgress: params.onProgress,
    abortSignal: params.abortSignal,
  });

  // A checksum is only needed (and only computed) when a backup copy was requested; it lets the backup be verified.
  const checksumSha256 = params.backupProviderId ? await computeBlobSha256(params.file).catch(() => '') : '';
  const wantsBackup = Boolean(params.backupProviderId && checksumSha256);

  const assetRef = await addDoc(collection(db, 'mediaAssets'), {
    ...(params.extraFields || {}),
    ownerUid: params.ownerUid,
    mediaCategory: params.mediaCategory,
    sourceCollection: params.sourceCollection,
    sourceDocId: '',
    fileName: params.file instanceof File ? params.file.name : params.objectKey.split('/').pop() || 'media',
    mimeType: params.mimeType,
    sizeBytes: result.bytes ?? params.file.size,
    durationSeconds: Math.round(result.durationSeconds ?? params.durationSeconds ?? 0),
    width: result.width ?? params.width ?? 0,
    height: result.height ?? params.height ?? 0,
    primaryProvider: 'cloudinary',
    primaryObjectKey: result.publicId || params.objectKey,
    primaryUrl: result.secureUrl,
    backupProvider: wantsBackup ? params.backupProviderId : null,
    backupObjectKey: wantsBackup ? `backups/${result.publicId || params.objectKey}` : '',
    backupUrl: '',
    checksumSha256,
    lifecycleStatus: wantsBackup ? 'backup_pending' : 'ready',
    backupStatus: wantsBackup ? 'pending' : 'none',
    integrityVerified: false,
    cloudinaryPublicId: result.publicId,
    cloudinaryFormat: result.format || '',
    thumbnailUrl: result.thumbnailUrl || '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (wantsBackup) {
    // Same job shape the existing backup engine already processes (copy from URL, verify SHA-256).
    await addDoc(collection(db, 'backupJobs'), {
      mediaAssetId: assetRef.id,
      ownerUid: params.ownerUid,
      sourceProvider: 'cloudinary',
      sourceObjectKey: result.publicId || params.objectKey,
      sourceUrl: result.secureUrl,
      targetProvider: params.backupProviderId,
      targetObjectKey: `backups/${result.publicId || params.objectKey}`,
      expectedSha256: checksumSha256,
      sizeBytes: params.file.size,
      status: 'pending',
      attempts: 0,
      maxAttempts: 3,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {
      // The upload itself succeeded; a missed backup job is picked up by "queue missing backups" in the admin panel.
    });
  }
  return { assetId: assetRef.id, result };
}
