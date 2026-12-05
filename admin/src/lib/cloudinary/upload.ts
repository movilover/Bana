import type { CloudinarySettings } from './settings';

export interface CloudinaryUploadResult {
  secureUrl: string;
  publicId: string;
  resourceType: 'image' | 'video' | 'raw';
  format?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  bytes?: number;
  thumbnailUrl?: string;
}

export class CloudinaryUploadError extends Error {
  code: string;
  status?: number;
  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = 'CloudinaryUploadError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Unsigned upload straight from the browser: POST {apiBase}/{cloudName}/{image|video}/upload
 * with `file` + `upload_preset`. Real progress via XMLHttpRequest. Never sends or needs an API secret.
 */
export function uploadToCloudinary(
  settings: CloudinarySettings,
  file: Blob | File,
  opts: { onProgress?: (pct: number) => void; abortSignal?: AbortSignal; fileName?: string } = {}
): Promise<CloudinaryUploadResult> {
  const mime = file.type || '';
  const resourceType: 'image' | 'video' = mime.startsWith('video/') ? 'video' : 'image';
  const url = `${settings.apiBase}/${encodeURIComponent(settings.cloudName)}/${resourceType}/upload`;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const form = new FormData();
    form.append('file', file, opts.fileName || (file instanceof File ? file.name : 'upload'));
    form.append('upload_preset', settings.uploadPreset);

    const onAbort = () => xhr.abort();
    opts.abortSignal?.addEventListener('abort', onAbort);
    const cleanup = () => opts.abortSignal?.removeEventListener('abort', onAbort);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && opts.onProgress) opts.onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onerror = () => {
      cleanup();
      reject(new CloudinaryUploadError('CLD_NET', 'Network connection failed while uploading to Cloudinary.'));
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(new CloudinaryUploadError('CLD_TIMEOUT', 'Cloudinary upload timed out.'));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };
    xhr.onload = () => {
      cleanup();
      let body: any = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300 && body?.secure_url) {
        opts.onProgress?.(100);
        const duration = typeof body.duration === 'number' ? body.duration : undefined;
        resolve({
          secureUrl: String(body.secure_url),
          publicId: String(body.public_id || ''),
          resourceType: (body.resource_type as 'image' | 'video' | 'raw') || resourceType,
          format: body.format,
          width: body.width,
          height: body.height,
          durationSeconds: duration,
          bytes: body.bytes,
          thumbnailUrl:
            resourceType === 'video' && body.secure_url
              ? String(body.secure_url).replace(/\.[a-z0-9]+$/i, '.jpg')
              : undefined,
        });
        return;
      }
      // Cloudinary returns { error: { message } } for rejected uploads (e.g. preset not found, size/format not allowed).
      const apiMessage = String(body?.error?.message || '').slice(0, 160);
      const lower = apiMessage.toLowerCase();
      if (lower.includes('preset')) {
        reject(new CloudinaryUploadError('CLD_PRESET', 'Upload preset is invalid or not allowed for unsigned uploads.', xhr.status));
      } else if (lower.includes('cloud_name') || lower.includes('cloud name') || xhr.status === 404) {
        reject(new CloudinaryUploadError('CLD_CLOUD', 'Cloudinary cloud name was not found.', xhr.status));
      } else if (lower.includes('size') || lower.includes('too large') || xhr.status === 413) {
        reject(new CloudinaryUploadError('CLD_SIZE', 'File size exceeds the allowed limit.', xhr.status));
      } else if (lower.includes('format') || lower.includes('file type') || lower.includes('invalid image')) {
        reject(new CloudinaryUploadError('CLD_FORMAT', 'File format is not supported.', xhr.status));
      } else {
        reject(new CloudinaryUploadError('CLD_REJECTED', 'Server rejected the upload.', xhr.status));
      }
    };

    xhr.open('POST', url);
    xhr.send(form);
  });
}
