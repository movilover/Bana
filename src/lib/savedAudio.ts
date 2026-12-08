/**
 * "Save Audio" on the Audio page. Stored per signed-in user on this device (localStorage), so it needs no new
 * Firestore collection or security rule. Every read/write is wrapped: private browsing or a full quota never throws.
 */
export interface SavedAudioEntry {
  id: string;
  title: string;
  authorUsername?: string;
  savedAt: number;
}

const keyFor = (uid: string) => `bana_saved_audio_${uid}`;

export function readSavedAudio(uid: string): SavedAudioEntry[] {
  try {
    const raw = localStorage.getItem(keyFor(uid));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => x && typeof x.id === 'string') : [];
  } catch {
    return [];
  }
}

export function isAudioSaved(uid: string, audioId: string): boolean {
  return readSavedAudio(uid).some((a) => a.id === audioId);
}

/** Returns the new saved state (true = now saved). */
export function toggleSavedAudio(uid: string, entry: Omit<SavedAudioEntry, 'savedAt'>): boolean {
  const list = readSavedAudio(uid);
  const exists = list.some((a) => a.id === entry.id);
  const next = exists ? list.filter((a) => a.id !== entry.id) : [{ ...entry, savedAt: Date.now() }, ...list].slice(0, 200);
  try {
    localStorage.setItem(keyFor(uid), JSON.stringify(next));
  } catch {
    /* storage unavailable: state just won't persist */
  }
  return !exists;
}
