/** Post media layouts (pure, no imports so it can be unit-tested in plain Node). */
export type PostLayout = 'classic' | 'columns' | 'frame';

/** Which layouts make sense: Columns needs at least two photos; videos can be Classic or Frame. */
export function availableLayouts(kind: 'image' | 'video', count: number): PostLayout[] {
  if (kind === 'video') return ['classic', 'frame'];
  return count >= 2 ? ['classic', 'columns', 'frame'] : ['classic', 'frame'];
}

/** Any stored / chosen value -> a layout that is valid for this media. Unknown values fall back to Classic. */
export function coerceLayout(layout: unknown, kind: 'image' | 'video', count: number): PostLayout {
  const wanted: PostLayout = layout === 'columns' || layout === 'frame' ? layout : 'classic';
  return availableLayouts(kind, count).includes(wanted) ? wanted : 'classic';
}

/** How many photo tiles the Columns grid shows, and how many are hidden behind "+N". */
export function columnsTiles(total: number): { shown: number; extra: number } {
  const shown = Math.min(total, 4);
  return { shown, extra: Math.max(0, total - shown) };
}
