import type { ReactionType } from '@/src/types/bana';

/**
 * Original, synthesized reaction sounds (Web Audio API). No audio files are needed,
 * so nothing can 404. Sounds only play from a user gesture, are very short and quiet,
 * and failures are swallowed so reactions never break.
 */
const STORAGE_KEY = 'bana.reactionSound';

export function isReactionSoundEnabled(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setReactionSoundEnabled(enabled: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    /* storage unavailable */
  }
}

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  try {
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = ctx || new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Create/resume the audio engine from a user gesture so a later completion sound is not blocked by autoplay rules. */
export function primeUiAudio() {
  getCtx();
}

// ---- Upload-complete sound (original BANA chime, synthesized; replaceable via UPLOAD_SOUND_CONFIG.customFileUrl) ----
export const UPLOAD_SOUND_CONFIG = {
  /** Put a short original/licensed file at public/sounds/bana-upload-complete.mp3 and set this to 'sounds/bana-upload-complete.mp3' to use it instead of the built-in chime. */
  customFileUrl: '' as string,
  defaultVolume: 0.6,
};
const UPLOAD_ENABLED_KEY = 'bana.uploadSound';
const UPLOAD_VOLUME_KEY = 'bana.uploadSoundVolume';

export function isUploadSoundEnabled(): boolean {
  try {
    return window.localStorage.getItem(UPLOAD_ENABLED_KEY) !== 'off';
  } catch {
    return true;
  }
}
export function setUploadSoundEnabled(enabled: boolean) {
  try {
    window.localStorage.setItem(UPLOAD_ENABLED_KEY, enabled ? 'on' : 'off');
  } catch {
    /* storage unavailable */
  }
}
export function getUploadSoundVolume(): number {
  try {
    const v = Number(window.localStorage.getItem(UPLOAD_VOLUME_KEY));
    return Number.isFinite(v) && v > 0 && v <= 1 ? v : UPLOAD_SOUND_CONFIG.defaultVolume;
  } catch {
    return UPLOAD_SOUND_CONFIG.defaultVolume;
  }
}
export function setUploadSoundVolume(volume: number) {
  try {
    window.localStorage.setItem(UPLOAD_VOLUME_KEY, String(Math.max(0.05, Math.min(1, volume))));
  } catch {
    /* storage unavailable */
  }
}

export function playUploadCompleteSound() {
  if (!isUploadSoundEnabled()) return;
  const volume = getUploadSoundVolume();
  try {
    if (UPLOAD_SOUND_CONFIG.customFileUrl) {
      const audio = new Audio(`${import.meta.env.BASE_URL}${UPLOAD_SOUND_CONFIG.customFileUrl}`);
      audio.volume = volume;
      void audio.play().catch(() => synthChime(volume));
      return;
    }
    synthChime(volume);
  } catch {
    /* sound must never break an upload */
  }
}

function synthChime(volume: number) {
  const c = getCtx();
  if (!c) return;
  // Soft rising three-note chime (C5 - E5 - G5), ~0.5 s.
  [523.25, 659.25, 783.99].forEach((f, i) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = f;
    const t0 = c.currentTime + 0.01 + i * 0.12;
    const peak = 0.12 * volume;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + 0.3);
  });
}

const PATTERNS: Record<ReactionType, { freqs: number[]; type: OscillatorType }> = {
  like: { freqs: [520, 780], type: 'sine' },
  love: { freqs: [440, 554, 659], type: 'sine' },
  care: { freqs: [392, 494, 587], type: 'sine' },
  haha: { freqs: [660, 740, 660, 740], type: 'triangle' },
  wow: { freqs: [420, 840], type: 'sine' },
  sad: { freqs: [440, 330], type: 'sine' },
  angry: { freqs: [220, 196], type: 'sawtooth' },
};

export function playReactionSound(reaction: ReactionType) {
  if (!isReactionSoundEnabled()) return;
  try {
    const c = getCtx();
    if (!c) return;
    const { freqs, type } = PATTERNS[reaction] || PATTERNS.like;
    const step = 0.07;
    const start = c.currentTime + 0.01;
    freqs.forEach((f, i) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.value = f;
      const t0 = start + i * step;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.05, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + step + 0.04);
      osc.connect(gain).connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + step + 0.06);
    });
  } catch {
    /* never let audio break a reaction */
  }
}
