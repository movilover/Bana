/**
 * Turns any upload failure into a clear, safe, user-facing explanation:
 * title, description, error code, suggested action and whether a retry makes sense.
 * It never exposes secrets, tokens, signed URLs or server internals.
 */
export interface UploadErrorInfo {
  code: string;
  title: string;
  description: string;
  action: string;
  retryable: boolean;
}

export interface UploadErrorContext {
  /** 'validate' | 'upload' | 'metadata' — where in the pipeline it failed (when known) */
  stage?: 'validate' | 'upload' | 'metadata';
}

function sanitize(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, '[link]')
    .replace(/\b(key|token|secret|signature|sig|password|authorization)\s*[=:]\s*\S+/gi, '$1=[hidden]')
    .replace(/[A-Za-z0-9_\-]{32,}/g, '[hidden]')
    .slice(0, 160);
}

export function classifyUploadError(error: unknown, ctx: UploadErrorContext = {}): UploadErrorInfo {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  const name = String((error as { name?: unknown } | null)?.name ?? '');
  const lower = `${raw} ${code} ${name}`.toLowerCase();
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  // Cloudinary errors carry their own codes (see src/lib/cloudinary/upload.ts).
  if (code === 'CLD_PRESET') {
    return { code, title: 'Upload preset is invalid.', description: 'The Cloudinary upload preset was not found or does not allow unsigned uploads.', action: 'Ask the site admin to check the Cloudinary settings (Upload Diagnostics → Cloudinary → Test).', retryable: false };
  }
  if (code === 'CLD_CLOUD') {
    return { code, title: 'Cloudinary configuration is missing.', description: 'The Cloudinary cloud name was not found.', action: 'Ask the site admin to check the Cloud Name in the Cloudinary settings.', retryable: false };
  }
  if (code === 'CLD_SIZE') {
    return { code, title: 'File size exceeds the allowed limit.', description: 'Cloudinary rejected the file because it is too large.', action: 'Choose a smaller file.', retryable: false };
  }
  if (code === 'CLD_FORMAT') {
    return { code, title: 'File format is not supported.', description: 'Cloudinary rejected this file type.', action: 'Use a JPG, PNG, WebP image or an MP4 video.', retryable: false };
  }
  if (code === 'CLD_NET' || code === 'CLD_TIMEOUT') {
    return { code, title: 'Network connection failed.', description: 'The connection to Cloudinary dropped or timed out.', action: 'Check your connection and retry.', retryable: true };
  }
  if (code === 'CLD_REJECTED') {
    return { code, title: 'Server rejected the upload.', description: 'Cloudinary refused this upload.', action: 'Try again; if it continues, contact the site admin.', retryable: true };
  }

  if (lower.includes('abort') || lower.includes('cancel')) {
    return { code: 'UPL_CANCELLED', title: 'Upload cancelled', description: 'The upload was stopped before it finished.', action: 'Start the upload again when you are ready.', retryable: true };
  }
  if (offline) {
    return { code: 'NET_001', title: 'Network connection failed.', description: 'You appear to be offline, so the file could not be sent.', action: 'Reconnect to the internet and try again.', retryable: true };
  }
  if (lower.includes('no media broker configured') || lower.includes('media broker') && lower.includes('not configured')) {
    return {
      code: 'UPL_CFG_001',
      title: 'Upload service is not configured.',
      description: 'The media upload service has not been set up for this site yet, so no file can be uploaded.',
      action: 'Ask the site admin to open Admin → Storage & Recovery → Upload Diagnostics and finish the setup.',
      retryable: false,
    };
  }
  if (lower.includes('requires billing') || lower.includes('billing approval') || lower.includes('billing')) {
    return { code: 'UPL_PROV_001', title: 'Storage provider is not available.', description: 'The selected storage provider is blocked on the current plan.', action: 'Ask the site admin to choose an available storage provider.', retryable: false };
  }
  if (lower.includes('duplicate upload')) {
    return { code: 'UPL_DUP_001', title: 'Already uploading.', description: 'This exact file is already being uploaded.', action: 'Wait for the current upload to finish.', retryable: false };
  }
  if (lower.includes('unsupported') || lower.includes('format') || lower.includes('mime') || lower.includes('codec') || lower.includes('file type')) {
    return { code: 'FILE_TYPE_001', title: 'File format is not supported.', description: 'This file type or codec cannot be uploaded.', action: 'Use an MP4, WebM or MOV video (H.264 recommended).', retryable: false };
  }
  if (lower.includes('exceed') || lower.includes('too large') || lower.includes('file size') || lower.includes('payload too large') || lower.includes('413')) {
    return { code: 'FILE_SIZE_001', title: 'File size exceeds the allowed limit.', description: 'The file is larger than this upload type allows.', action: 'Choose a smaller or shorter video, or compress it first.', retryable: false };
  }
  if (lower.includes('unauthenticated') || lower.includes('auth/') || lower.includes('401') || lower.includes('id token') || lower.includes('sign in')) {
    return { code: 'AUTH_001', title: 'Authentication failed.', description: 'Your session could not be verified for this upload.', action: 'Sign out, sign in again and retry. Your email must be verified.', retryable: true };
  }
  if (lower.includes('quota') || lower.includes('resource-exhausted') || lower.includes('429')) {
    return { code: 'UPL_QUOTA_001', title: 'Upload limit reached.', description: 'The storage or request limit has been reached for now.', action: 'Try again later or use a smaller file.', retryable: true };
  }
  if (ctx.stage === 'metadata' || lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    return ctx.stage === 'metadata'
      ? { code: 'META_001', title: 'Video upload succeeded but metadata save failed.', description: 'The file was sent, but the post details could not be saved.', action: 'Tap Retry. If it keeps failing, contact support with the code below.', retryable: true }
      : { code: 'PERM_001', title: 'Server rejected the upload.', description: 'You do not have permission for this action right now.', action: 'Verify your email and try again; if it continues, contact support.', retryable: false };
  }
  if (lower.includes('403') || lower.includes('unauthorized') || lower.includes('forbidden') || lower.includes('rejected')) {
    return { code: 'PERM_001', title: 'Server rejected the upload.', description: 'The upload service refused this request.', action: 'Try again; if it continues, contact the site admin.', retryable: true };
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('network') || lower.includes('timeout') || lower.includes('timed out') || lower.includes('cors')) {
    return { code: 'NET_002', title: 'Network connection failed.', description: 'The upload service could not be reached, or the connection dropped.', action: 'Check your connection and retry. If it keeps happening, tell the site admin (it may be a server or CORS setup issue).', retryable: true };
  }
  return {
    code: 'UPL_UNKNOWN_001',
    title: 'Upload failed.',
    description: raw ? sanitize(raw) : 'Something unexpected went wrong while uploading.',
    action: 'Please try again. If it keeps failing, contact support with the code below.',
    retryable: true,
  };
}

export function uploadErrorToText(info: UploadErrorInfo): string {
  return `${info.title}\n${info.description}\nWhat to do: ${info.action}\nError code: ${info.code}`;
}
