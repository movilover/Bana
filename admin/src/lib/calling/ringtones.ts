import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/src/firebase';

/**
 * Built-in BANA ring tones, synthesised with the Web Audio API (no audio file, no external asset).
 * Admin settings live in their own document `adminSettings/callSounds`, so changing a sound never touches
 * the calling configuration (`adminSettings/calling`).
 */
export type RingPreset = 'soft' | 'chime' | 'classic' | 'digital';

export const RING_PRESETS: { id: RingPreset; label: string }[] = [
  { id: 'soft', label: 'Soft (default)' },
  { id: 'chime', label: 'Chime' },
  { id: 'classic', label: 'Classic' },
  { id: 'digital', label: 'Digital' },
];

export interface CallSoundConfig {
  enabled: boolean;
  incoming: RingPreset;
  outgoing: RingPreset;
}

export const DEFAULT_CALL_SOUNDS: CallSoundConfig = { enabled: true, incoming: 'soft', outgoing: 'soft' };

interface Note {
  freq: number;
  at: number;
  dur: number;
  gain: number;
}

const PATTERNS: Record<RingPreset, { notes: Note[]; repeatMs: number }> = {
  soft: { notes: [{ freq: 523.25, at: 0, dur: 0.35, gain: 0.05 }], repeatMs: 2400 },
  chime: {
    notes: [
      { freq: 659.25, at: 0, dur: 0.3, gain: 0.05 },
      { freq: 880, at: 0.22, dur: 0.45, gain: 0.05 },
    ],
    repeatMs: 2600,
  },
  classic: {
    notes: [
      { freq: 440, at: 0, dur: 0.4, gain: 0.05 },
      { freq: 480, at: 0, dur: 0.4, gain: 0.05 },
      { freq: 440, at: 0.55, dur: 0.4, gain: 0.05 },
      { freq: 480, at: 0.55, dur: 0.4, gain: 0.05 },
    ],
    repeatMs: 3200,
  },
  digital: {
    notes: [
      { freq: 880, at: 0, dur: 0.12, gain: 0.04 },
      { freq: 880, at: 0.2, dur: 0.12, gain: 0.04 },
      { freq: 880, at: 0.4, dur: 0.12, gain: 0.04 },
    ],
    repeatMs: 2200,
  },
};

const VALID = new Set<string>(['soft', 'chime', 'classic', 'digital']);
const asPreset = (v: unknown, fallback: RingPreset): RingPreset => (typeof v === 'string' && VALID.has(v) ? (v as RingPreset) : fallback);

export async function fetchCallSoundConfig(): Promise<CallSoundConfig> {
  try {
    const snap = await getDoc(doc(db, 'adminSettings', 'callSounds'));
    if (snap.exists()) {
      const d = snap.data();
      return {
        enabled: d.enabled !== false,
        incoming: asPreset(d.incoming, DEFAULT_CALL_SOUNDS.incoming),
        outgoing: asPreset(d.outgoing, DEFAULT_CALL_SOUNDS.outgoing),
      };
    }
  } catch {
    // Settings unreadable: keep the built-in defaults.
  }
  return DEFAULT_CALL_SOUNDS;
}

/** Plays one cycle of the pattern. Browsers may block audio until the user interacts; that is ignored. */
export function playRingCycle(preset: RingPreset): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    let end = 0;
    for (const n of PATTERNS[preset].notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, ctx.currentTime + n.at);
      gain.gain.setValueAtTime(n.gain, ctx.currentTime + n.at);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + n.at + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + n.at);
      osc.stop(ctx.currentTime + n.at + n.dur + 0.01);
      end = Math.max(end, n.at + n.dur);
    }
    window.setTimeout(() => ctx.close().catch(() => {}), Math.ceil(end * 1000) + 100);
  } catch {
    // ignore
  }
}

export const ringRepeatMs = (preset: RingPreset): number => PATTERNS[preset].repeatMs;
