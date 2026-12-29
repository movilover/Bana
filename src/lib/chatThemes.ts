export type ChatTheme = { id: string; name: string; background: string; bubble: string };

const tile = (body: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='90' height='90'>${body}</svg>`)}")`;
const petals = (c: string) => [0, 72, 144, 216, 288].map((a) => `<ellipse cx='30' cy='20' rx='6' ry='10' fill='${c}' transform='rotate(${a} 30 30)'/>`).join('') + `<circle cx='30' cy='30' r='4' fill='#ffd54a'/>`;

/** Five original BANA themes, drawn with gradients and small inline patterns. */
export const CHAT_THEMES: ChatTheme[] = [
  { id: 'sakura', name: 'Sakura Night', background: `${tile(`<g opacity='.22'>${petals('#ff9ec4')}</g>`)}, linear-gradient(160deg,#2a1033,#5b1f45)`, bubble: 'linear-gradient(135deg,#ff5f9e,#b5368f)' },
  { id: 'lotus', name: 'Lotus Pond', background: `${tile(`<g opacity='.2'>${petals('#8ef0d0')}</g>`)}, linear-gradient(180deg,#06282d,#0e5c55)`, bubble: 'linear-gradient(135deg,#14b88a,#0b7d8f)' },
  { id: 'jamdani', name: 'Jamdani', background: `${tile(`<path d='M45 8 60 45 45 82 30 45Z M8 45h20 M62 45h20' fill='none' stroke='#f3d28b' stroke-opacity='.25' stroke-width='2'/>`)}, linear-gradient(160deg,#3a0d14,#6d1a24)`, bubble: 'linear-gradient(135deg,#c8912f,#9a3f1c)' },
  { id: 'aurora', name: 'Aurora', background: 'radial-gradient(at 20% 15%,#1fd1a566,transparent 55%),radial-gradient(at 85% 55%,#7c5cff77,transparent 55%),#070b1f', bubble: 'linear-gradient(135deg,#2f80ff,#7c3aed)' },
  { id: 'golden', name: 'Golden Sky', background: `${tile(`<circle cx='18' cy='22' r='1.6' fill='#fff' opacity='.7'/><circle cx='66' cy='58' r='1' fill='#fff' opacity='.6'/>`)}, linear-gradient(180deg,#141a3d,#7a3b52 60%,#d98b3a)`, bubble: 'linear-gradient(135deg,#ff8a3d,#e0447a)' },
];

const KEY = 'bana_chat_theme_';
export function loadChatTheme(chatId?: string): ChatTheme | null {
  try {
    const raw = chatId && localStorage.getItem(KEY + chatId);
    if (!raw) return null;
    if (raw.startsWith('data:image/')) return { id: 'custom', name: 'Custom', background: `url("${raw}") center/cover`, bubble: 'linear-gradient(135deg,#0866ff,#0650c8)' };
    return CHAT_THEMES.find((t) => t.id === raw) || null;
  } catch { return null; }
}
export function saveChatTheme(chatId: string, value: string) {
  if (value) localStorage.setItem(KEY + chatId, value);
  else localStorage.removeItem(KEY + chatId);
}

/** Draws an image file onto a canvas no larger than max pixels; round = circular sticker with a white edge. */
export async function drawImageFile(file: Blob, max: number, round = false): Promise<HTMLCanvasElement> {
  const img = await createImageBitmap(file);
  const c = document.createElement('canvas');
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  c.width = round ? max : Math.round(img.width * scale);
  c.height = round ? max : Math.round(img.height * scale);
  const x = c.getContext('2d')!;
  if (!round) { x.drawImage(img, 0, 0, c.width, c.height); return c; }
  const side = Math.min(img.width, img.height), r = max / 2;
  x.beginPath(); x.arc(r, r, r - 8, 0, 7); x.save(); x.clip();
  x.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 8, 8, max - 16, max - 16);
  x.restore(); x.lineWidth = 12; x.strokeStyle = '#fff'; x.stroke();
  return c;
}
