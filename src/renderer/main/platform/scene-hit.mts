const maskWidth = 240;
const maskHeight = 135;

export function hitSceneLayer<Layer extends { bits: Uint8Array }>(layers: readonly Layer[], x: number, y: number) {
  if (x < 0 || y < 0 || x >= 1 || y >= 1) return null;
  const index = Math.floor(y * maskHeight) * maskWidth + Math.floor(x * maskWidth);
  return layers.findLast((layer) => (layer.bits[index >> 3] & (1 << (index & 7))) !== 0) ?? null;
}
