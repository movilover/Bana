import { isReactionSoundEnabled } from '@/src/lib/reactionSound';

let last = 0;

/** Two soft tones, at most once every 4 seconds; follows the sound effects setting. */
function chime() {
  if (!isReactionSoundEnabled() || Date.now() - last < 4000) return;
  last = Date.now();
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx: AudioContext = new Ctx();
    [660, 880].forEach((hz, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime + i * 0.12;
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.08, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(at);
      o.stop(at + 0.25);
    });
    window.setTimeout(() => void ctx.close(), 800);
  } catch {
    /* no audio available */
  }
}

export const canAskForAlerts = () =>
  !(window as any).BanaAndroid && 'Notification' in window && Notification.permission === 'default';

export async function enableAlerts() {
  if ('Notification' in window) await Notification.requestPermission();
}

/** Chime while visible; a system notification while in the background (only as long as the app is still running). */
export function alertUser(body: string) {
  if (!document.hidden) return chime();
  const android = (window as any).BanaAndroid;
  if (android?.notify) return android.notify('BANA', body);
  if ('Notification' in window && Notification.permission === 'granted') {
    navigator.serviceWorker?.ready.then((r) => r.showNotification('BANA', { body, tag: 'bana' })).catch(() => {});
  }
}

export function registerAlertWorker() {
  navigator.serviceWorker?.register(`${(import.meta as any).env.BASE_URL}sw.js`).catch(() => {});
}
