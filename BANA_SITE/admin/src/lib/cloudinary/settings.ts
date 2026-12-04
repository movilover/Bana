/**
 * Cloudinary is an OPTIONAL upload path that sits beside the existing multi-cloud (Media Broker) system.
 * It only handles the content types an admin switches on. Everything else (and every failure to read
 * these settings) keeps using the existing system, so nothing that works today can be broken by this.
 *
 * Only PUBLIC values live here (cloud name, upload preset name, toggles). No API secret is ever read,
 * stored or sent by the browser. Uploads use an *unsigned upload preset* configured in the Cloudinary console.
 */
export type CloudinaryPurpose =
  | 'profilePicture'
  | 'coverPhoto'
  | 'storyPhoto'
  | 'storyVideo'
  | 'postPhotos'
  | 'otherPhotos';

export interface CloudinarySettings {
  /** Master switch. Off = the existing system handles everything. */
  enabled: boolean;
  cloudName: string;
  uploadPreset: string;
  /** Only change if Cloudinary documents a different API base for your account. */
  apiBase: string;
  toggles: Record<CloudinaryPurpose, boolean>;
}

export const CLOUDINARY_SETTINGS_DOC = { collection: 'storageProviders', id: 'cloudinary_settings' } as const;
export const DEFAULT_CLOUDINARY_API_BASE = 'https://api.cloudinary.com/v1_1';

export const CLOUDINARY_PURPOSES: Array<{ id: CloudinaryPurpose; label: string; hint: string }> = [
  { id: 'profilePicture', label: 'Profile pictures', hint: 'Avatar uploads (profile, onboarding)' },
  { id: 'coverPhoto', label: 'Cover photos', hint: 'Profile cover images' },
  { id: 'storyPhoto', label: 'Story photos', hint: '24-hour story images' },
  { id: 'storyVideo', label: 'Story videos', hint: '24-hour story videos' },
  { id: 'postPhotos', label: 'Post photos', hint: 'Images attached to posts' },
  { id: 'otherPhotos', label: 'Other photos', hint: 'Marketplace, communities, ad images and similar' },
];

export const DEFAULT_CLOUDINARY_SETTINGS: CloudinarySettings = {
  enabled: false,
  cloudName: '',
  uploadPreset: '',
  apiBase: DEFAULT_CLOUDINARY_API_BASE,
  toggles: {
    profilePicture: false,
    coverPhoto: false,
    storyPhoto: false,
    storyVideo: false,
    postPhotos: false,
    otherPhotos: false,
  },
};

/** Normalises whatever is stored (older/partial docs included) into a complete settings object. */
export function normalizeCloudinarySettings(raw: unknown): CloudinarySettings {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<CloudinarySettings>;
  const toggles = { ...DEFAULT_CLOUDINARY_SETTINGS.toggles, ...(d.toggles || {}) };
  (Object.keys(toggles) as CloudinaryPurpose[]).forEach((k) => {
    toggles[k] = toggles[k] === true;
  });
  return {
    enabled: d.enabled === true,
    cloudName: String(d.cloudName || '').trim(),
    uploadPreset: String(d.uploadPreset || '').trim(),
    apiBase: String(d.apiBase || DEFAULT_CLOUDINARY_API_BASE).trim().replace(/\/+$/, '') || DEFAULT_CLOUDINARY_API_BASE,
    toggles,
  };
}

/** Cloud names and preset names are simple identifiers. Reject anything else before building a URL. */
export function validateCloudinarySettings(s: CloudinarySettings): string[] {
  const errors: string[] = [];
  if (!/^[A-Za-z0-9_-]{2,64}$/.test(s.cloudName)) errors.push('Cloud name must be 2–64 letters, numbers, "-" or "_".');
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(s.uploadPreset)) errors.push('Upload preset name may only contain letters, numbers, ".", "-" and "_".');
  try {
    const u = new URL(s.apiBase);
    if (u.protocol !== 'https:') errors.push('API base must start with https://');
  } catch {
    errors.push('API base is not a valid URL.');
  }
  return errors;
}

/**
 * Decide which toggle governs a given upload, from the same object-key conventions the app already uses.
 * Returns null for anything Cloudinary must never handle (voice, documents, reels, post videos, messages, backups...).
 */
export function resolveCloudinaryPurpose(objectKey: string, mimeType: string): CloudinaryPurpose | null {
  const p = objectKey.toLowerCase();
  const isImage = mimeType.startsWith('image/');
  const isVideo = mimeType.startsWith('video/');
  if (p.startsWith('users/') || p.startsWith('profiles/')) {
    if (!isImage) return null;
    if (p.includes('cover')) return 'coverPhoto';
    if (p.includes('avatar')) return 'profilePicture';
    return null;
  }
  if (p.startsWith('stories/')) return isVideo ? 'storyVideo' : isImage ? 'storyPhoto' : null;
  if (p.startsWith('posts/')) return isImage ? 'postPhotos' : null; // post VIDEOS stay on the existing system
  if (p.startsWith('marketplace/') || p.startsWith('products/') || p.startsWith('communities/') || p.startsWith('ads/')) {
    return isImage ? 'otherPhotos' : null;
  }
  return null; // reels, voice, messages, documents/verification, backups: never Cloudinary
}

/** Whether this specific upload should go through Cloudinary right now. */
export function shouldUseCloudinary(settings: CloudinarySettings, objectKey: string, mimeType: string): boolean {
  if (!settings.enabled) return false;
  if (validateCloudinarySettings(settings).length > 0) return false;
  const purpose = resolveCloudinaryPurpose(objectKey, mimeType);
  return purpose !== null && settings.toggles[purpose] === true;
}
