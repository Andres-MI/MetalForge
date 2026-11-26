/** Scrolling window over a long list (Turbo's arcades, the course's modules). Pure. */

/** First visible row so that `index` is in view, moving as little as possible from the current `top`. */
export function scrollTop(top: number, index: number, count: number, visible: number): number {
  const max = Math.max(0, count - visible);
  if (index < top) return Math.min(max, index);
  if (index >= top + visible) return Math.min(max, index - visible + 1);
  return Math.min(max, Math.max(0, top));
}

/** "↑ 3-8/10 ↓": where the window is, with an arrow only on the side that has more rows; empty when everything fits. */
export function windowLabel(top: number, count: number, visible: number): string {
  if (count <= visible) return '';
  const last = Math.min(count, top + visible);
  return `${top > 0 ? '↑ ' : ''}${top + 1}-${last}/${count}${last < count ? ' ↓' : ''}`;
}
