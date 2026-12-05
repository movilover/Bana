/**
 * Background themes for plain text posts. The chosen id is saved on the post as `textTheme`.
 * Posts without `textTheme` (all existing posts) render exactly as before.
 */
export interface TextPostTheme {
  id: string;
  label: string;
  /** Tailwind classes for the themed block (literal strings so Tailwind can see them). */
  cls: string;
}

export const TEXT_POST_THEMES: TextPostTheme[] = [
  { id: 'minimal', label: 'Minimal', cls: 'bg-white text-neutral-950 border border-neutral-300' },
  { id: 'light', label: 'Light', cls: 'bg-neutral-100 text-neutral-950' },
  { id: 'dark', label: 'Dark', cls: 'bg-neutral-950 text-white' },
  { id: 'professional', label: 'Professional', cls: 'bg-slate-800 text-white' },
  { id: 'gradient', label: 'Gradient', cls: 'bg-gradient-to-br from-blue-700 to-slate-900 text-white' },
];

export function getTextPostTheme(id?: string | null): TextPostTheme | null {
  return TEXT_POST_THEMES.find((t) => t.id === id) || null;
}

/** Larger type for short posts, smaller for long ones, so text stays readable on mobile. */
export function textPostFontClass(length: number): string {
  if (length <= 80) return 'text-2xl sm:text-3xl';
  if (length <= 180) return 'text-xl sm:text-2xl';
  return 'text-base sm:text-lg';
}

/** Themed rendering is for short text posts; longer ones keep the normal layout. */
export const TEXT_THEME_MAX_CHARS = 280;
