/**
 * Builds an absolute, shareable URL that respects the deployment base path (e.g. GitHub Pages sub-path).
 * Pure: pass `window.location.origin` and `import.meta.env.BASE_URL`.
 *   buildShareUrl('https://x.io', '/app/', '/reels?reel=1') -> 'https://x.io/app/reels?reel=1'
 */
export function buildShareUrl(origin: string, baseUrl: string | undefined, path: string): string {
  const o = String(origin || '').replace(/\/+$/, '');
  const b = String(baseUrl || '/').replace(/^\/*/, '/').replace(/\/+$/, '');
  const p = String(path || '').replace(/^\/+/, '');
  return `${o}${b}/${p}`;
}
