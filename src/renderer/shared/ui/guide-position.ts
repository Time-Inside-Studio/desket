type Box = { left: number; top: number; width: number; height: number };
type Size = Pick<Box, 'width' | 'height'>;

// CSS pixels. Keep the focus outline inside the opening and the arrow clear of rounded corners.
const padding = 6,
  margin = 12,
  gap = 16,
  corner = 20,
  minimumHeight = 64;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function guidePosition(target: Box, bubble: Size, viewport: Size) {
  const left = Math.max(2, target.left - padding);
  const top = Math.max(2, target.top - padding);
  const right = Math.min(viewport.width - 2, target.left + target.width + padding);
  const bottom = Math.min(viewport.height - 2, target.top + target.height + padding);
  if (target.width <= 0 || target.height <= 0 || right <= left || bottom <= top) return null;
  const below = viewport.height - bottom - gap - margin;
  const above = top - gap - margin;
  const after = viewport.width - right - gap - margin;
  const before = left - gap - margin;
  const side =
    below >= bubble.height
      ? 'bottom'
      : above >= bubble.height
        ? 'top'
        : after >= bubble.width
          ? 'right'
          : before >= bubble.width
            ? 'left'
            : below >= above
              ? 'bottom'
              : 'top';
  const vertical = side === 'bottom' || side === 'top';
  const maxHeight = side === 'top' ? above : side === 'bottom' ? below : viewport.height - 2 * margin;
  const height = Math.min(maxHeight, bubble.height);
  if (height < minimumHeight) return null;
  const cx = (left + right) / 2,
    cy = (top + bottom) / 2;
  const x = vertical
    ? clamp(cx - bubble.width / 2, margin, viewport.width - margin - bubble.width)
    : side === 'right'
      ? right + gap
      : left - gap - bubble.width;
  const y = vertical
    ? side === 'bottom'
      ? bottom + gap
      : top - gap - height
    : clamp(cy - height / 2, margin, viewport.height - margin - height);
  return {
    ring: { left, top, width: right - left, height: bottom - top },
    card: { left: x, top: y, maxHeight },
    side,
    arrow: vertical ? clamp(cx - x, corner, bubble.width - corner) : clamp(cy - y, corner, height - corner),
  };
}
