/**
 * Media Type -> Provider routing (pure logic, no Firebase imports so it can be unit-tested under plain Node).
 *
 * Stored in `adminSettings/mediaRouting` (public values only: provider NAMES, never credentials).
 * Default = every route DISABLED, which means the existing upload system behaves exactly as before.
 */
export type RouteType =
  | 'profile_picture'
  | 'cover_photo'
  | 'story_photo'
  | 'story_video'
  | 'post_photo'
  | 'reel_video'
  | 'long_video'
  | 'audio';

export type RouteProviderId =
  | 'cloudinary'
  | 'cloudflare_r2'
  | 'backblaze_b2'
  | 'supabase_storage'
  | 'generic_s3'
  | 'cloudflare_stream'
  | 'mux';

export const ROUTE_TYPES: Array<{ id: RouteType; label: string }> = [
  { id: 'profile_picture', label: 'Profile Picture' },
  { id: 'cover_photo', label: 'Cover Photo' },
  { id: 'story_photo', label: 'Story Photo' },
  { id: 'story_video', label: 'Story Video' },
  { id: 'post_photo', label: 'Post Photo' },
  { id: 'reel_video', label: 'Reels Video' },
  { id: 'long_video', label: 'Long Video' },
  { id: 'audio', label: 'Audio / Voice' },
];

const IMAGE_TYPES: RouteType[] = ['profile_picture', 'cover_photo', 'story_photo', 'post_photo'];
const ALL_TYPES: RouteType[] = ROUTE_TYPES.map((t) => t.id);

export interface RouteProviderInfo {
  id: RouteProviderId;
  label: string;
  /** 'integrated' = BANA has working upload code for it. 'prepared' = configuration only, NOT usable. */
  integration: 'integrated' | 'prepared';
  /** Media types this provider may be the PRIMARY for. */
  primaryFor: RouteType[];
  /** Whether it can be chosen as a BACKUP (copy target through the Media Broker). */
  canBeBackup: boolean;
  note: string;
}

export const ROUTE_PROVIDERS: RouteProviderInfo[] = [
  {
    id: 'cloudinary',
    label: 'Cloudinary',
    integration: 'integrated',
    primaryFor: [...IMAGE_TYPES, 'story_video'],
    canBeBackup: false,
    note: 'Browser upload with an unsigned preset (no secret in the browser). Cloudinary docs: Free plan = 25 credits/month, max 10 MB per image and 100 MB per video; check your own plan.',
  },
  {
    id: 'cloudflare_r2',
    label: 'Cloudflare R2',
    integration: 'integrated',
    primaryFor: ALL_TYPES,
    canBeBackup: true,
    note: 'Object storage through the BANA Media Broker worker. Cloudflare docs: free tier = 10 GB-month, 1M Class A and 10M Class B operations per month, no egress fee.',
  },
  {
    id: 'backblaze_b2',
    label: 'Backblaze B2',
    integration: 'integrated',
    primaryFor: ALL_TYPES,
    canBeBackup: true,
    note: 'S3-compatible object storage through the Media Broker.',
  },
  {
    id: 'supabase_storage',
    label: 'Supabase Storage',
    integration: 'integrated',
    primaryFor: ALL_TYPES,
    canBeBackup: true,
    note: 'Object storage only, NOT a video streaming service. Supabase docs: Free plan = 1 GB storage, 50 MB max file, 5 GB egress + 5 GB cached egress.',
  },
  {
    id: 'generic_s3',
    label: 'Generic S3-compatible',
    integration: 'integrated',
    primaryFor: ALL_TYPES,
    canBeBackup: true,
    note: 'Any AWS Signature V4 S3-compatible endpoint.',
  },
  {
    id: 'cloudflare_stream',
    label: 'Cloudflare Stream',
    integration: 'integrated',
    primaryFor: ['reel_video', 'long_video'],
    canBeBackup: false,
    note: 'Video adapter that already exists in BANA (needs its Worker configured).',
  },
  {
    id: 'mux',
    label: 'Mux',
    integration: 'prepared',
    primaryFor: ['reel_video', 'long_video'],
    canBeBackup: false,
    note: 'NOT integrated yet: needs a secure backend (token secret, direct-upload URLs, webhooks). Cannot be selected. Mux docs: Free plan includes 100K delivery minutes/month; storage is billed per minute, so confirm limits on mux.com first.',
  },
];

export interface RouteRule {
  enabled: boolean;
  primary: RouteProviderId | '';
  backup: RouteProviderId | '';
}

export interface AudioLimits {
  /** 0 = no extra limit beyond the provider/rules limit. */
  maxSizeMB: number;
  /** Allowed audio sub-types, e.g. ['webm','mp4','mpeg','ogg','wav']. Empty = no extra restriction. */
  formats: string[];
}

export interface MediaRoutingConfig {
  version: 1;
  /** Admin opt-in: if the primary fails for a transient reason, try the backup provider for this upload. */
  autoFallback: boolean;
  routes: Record<RouteType, RouteRule>;
  audio: AudioLimits;
}

const emptyRule = (): RouteRule => ({ enabled: false, primary: '', backup: '' });

export const DEFAULT_MEDIA_ROUTING: MediaRoutingConfig = {
  version: 1,
  autoFallback: false,
  routes: ALL_TYPES.reduce((acc, t) => ({ ...acc, [t]: emptyRule() }), {} as Record<RouteType, RouteRule>),
  audio: { maxSizeMB: 0, formats: [] },
};

const PROVIDER_IDS = new Set<string>(ROUTE_PROVIDERS.map((p) => p.id));

export function normalizeMediaRouting(raw: unknown): MediaRoutingConfig {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<MediaRoutingConfig>;
  const routes = { ...DEFAULT_MEDIA_ROUTING.routes };
  for (const t of ALL_TYPES) {
    const r = (d.routes && (d.routes as Record<string, any>)[t]) || {};
    routes[t] = {
      enabled: r.enabled === true,
      primary: PROVIDER_IDS.has(r.primary) ? r.primary : '',
      backup: PROVIDER_IDS.has(r.backup) ? r.backup : '',
    };
  }
  const maxSizeMB = Math.max(0, Math.min(1024, Math.round(Number(d.audio?.maxSizeMB || 0))));
  const formats = Array.isArray(d.audio?.formats)
    ? d.audio!.formats.map((f) => String(f).toLowerCase().replace(/[^a-z0-9.+-]/g, '')).filter(Boolean).slice(0, 12)
    : [];
  return { version: 1, autoFallback: d.autoFallback === true, routes, audio: { maxSizeMB, formats } };
}

const providerInfo = (id: string) => ROUTE_PROVIDERS.find((p) => p.id === id);

/** Returns human-readable problems. Empty array = the configuration may be saved. */
export function validateMediaRouting(cfg: MediaRoutingConfig): string[] {
  const errors: string[] = [];
  for (const t of ROUTE_TYPES) {
    const rule = cfg.routes[t.id];
    if (!rule.enabled) continue;
    if (!rule.primary) {
      errors.push(`${t.label}: choose a primary provider or switch the route off.`);
      continue;
    }
    const p = providerInfo(rule.primary);
    if (!p || p.integration !== 'integrated') {
      errors.push(`${t.label}: ${p?.label || rule.primary} is not integrated and cannot be the primary provider.`);
    } else if (!p.primaryFor.includes(t.id)) {
      errors.push(`${t.label}: ${p.label} cannot be the primary provider for this media type.`);
    }
    if (rule.backup) {
      const b = providerInfo(rule.backup);
      if (rule.backup === rule.primary) errors.push(`${t.label}: the backup provider must differ from the primary provider.`);
      else if (!b || b.integration !== 'integrated' || !b.canBeBackup) {
        errors.push(`${t.label}: ${b?.label || rule.backup} cannot be used as a backup provider.`);
      }
    }
  }
  if (cfg.autoFallback && !ROUTE_TYPES.some((t) => cfg.routes[t.id].enabled && cfg.routes[t.id].backup)) {
    errors.push('Auto-fallback is on but no enabled route has a backup provider.');
  }
  return errors;
}

/** Same object-key conventions the app already uses. null = not a routed media type. */
export function resolveRouteType(objectKey: string, mimeType: string): RouteType | null {
  const p = objectKey.toLowerCase();
  const isImage = mimeType.startsWith('image/');
  const isVideo = mimeType.startsWith('video/');
  const isAudio = mimeType.startsWith('audio/');
  if (p.startsWith('users/') || p.startsWith('profiles/')) {
    if (!isImage) return null;
    if (p.includes('cover')) return 'cover_photo';
    if (p.includes('avatar')) return 'profile_picture';
    return null;
  }
  if (p.startsWith('stories/')) return isVideo ? 'story_video' : isImage ? 'story_photo' : null;
  if (p.startsWith('reels/')) return isVideo && !p.includes('thumb_') ? 'reel_video' : null;
  if (p.startsWith('voice/')) return isAudio ? 'audio' : null;
  if (p.startsWith('posts/')) return isImage ? 'post_photo' : isVideo ? 'long_video' : isAudio ? 'audio' : null;
  return null; // messages, documents/verification, marketplace, ads, communities: existing system
}

export interface ActiveRoute {
  type: RouteType;
  rule: RouteRule;
  autoFallback: boolean;
}

/** The route that must handle this upload, or null when the existing system should (route off / invalid). */
export function getActiveRoute(cfg: MediaRoutingConfig, objectKey: string, mimeType: string): ActiveRoute | null {
  const type = resolveRouteType(objectKey, mimeType);
  if (!type) return null;
  const rule = cfg.routes[type];
  if (!rule.enabled || !rule.primary) return null;
  const p = providerInfo(rule.primary);
  if (!p || p.integration !== 'integrated' || !p.primaryFor.includes(type)) return null;
  const backup = rule.backup && rule.backup !== rule.primary && providerInfo(rule.backup)?.canBeBackup ? rule.backup : '';
  return { type, rule: { ...rule, backup }, autoFallback: cfg.autoFallback };
}

/** Audio-only extra limits chosen by the admin. Returns an error sentence or null. */
export function checkAudioLimits(cfg: MediaRoutingConfig, mimeType: string, sizeBytes: number): string | null {
  if (cfg.audio.maxSizeMB > 0 && sizeBytes > cfg.audio.maxSizeMB * 1024 * 1024) {
    return `Audio file is larger than the allowed ${cfg.audio.maxSizeMB} MB.`;
  }
  if (cfg.audio.formats.length > 0) {
    const sub = mimeType.toLowerCase().split('/')[1]?.split(';')[0] || '';
    if (!cfg.audio.formats.some((f) => sub === f || sub.includes(f))) {
      return `Audio format "${sub || mimeType}" is not allowed. Allowed: ${cfg.audio.formats.join(', ')}.`;
    }
  }
  return null;
}

export type RouteErrorKind = 'config' | 'credential' | 'permission' | 'cancelled' | 'transient';

/** Classifies an upload error so we never retry blindly on credential / permission problems. */
export function classifyRouteError(err: unknown): RouteErrorKind {
  const e = err as { name?: string; message?: string; code?: string; status?: number } | null;
  if (e?.name === 'AbortError') return 'cancelled';
  if (e?.code === 'BANA_ROUTE_CONFIG') return 'config';
  const msg = String(e?.message || '').toLowerCase();
  const status = Number(e?.status || 0);
  if (status === 401 || /invalid (api )?(key|credential|signature|token)|unauthori[sz]ed|authentication failed|access key/.test(msg)) return 'credential';
  if (status === 403 || /forbidden|permission[- ]denied|not allowed|access denied/.test(msg)) return 'permission';
  if (/preset|cloud name|bucket|not configured|no media broker|configuration/.test(msg)) return 'config';
  return 'transient';
}

/** Fallback to the backup provider is only attempted for transient failures. */
export function isFallbackAllowed(err: unknown): boolean {
  return classifyRouteError(err) === 'transient';
}

/** Can the backup provider accept this particular file? (Supabase Free = 50 MB per file, from the provider catalog.) */
export function isBackupCompatible(backup: RouteProviderId, sizeBytes: number): { ok: boolean; reason?: string } {
  if (backup === 'supabase_storage' && sizeBytes > 50 * 1024 * 1024) {
    return { ok: false, reason: 'Backup provider Supabase Storage (Free plan) accepts files up to 50 MB.' };
  }
  return { ok: true };
}
