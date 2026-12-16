export function placeSceneLayer(order: string[], id: string, markOrder: string[]) {
  const original = order.indexOf(id);
  const recorded = markOrder.indexOf(id);
  if (original < 0 || recorded < 0) return order;

  const before = new Set(markOrder.slice(0, recorded));
  const after = new Set(markOrder.slice(recorded + 1));
  const others = order.filter((key) => key !== id);
  const weight = (key: string) => (key.startsWith('scenery:') ? order.length : 1);
  let cost = others.reduce((sum, key) => sum + (before.has(key) ? weight(key) : 0), 0);
  let lowest = cost;
  let best = 0;
  for (const [index, key] of others.entries()) {
    if (before.has(key)) cost -= weight(key);
    if (after.has(key)) cost += weight(key);
    const candidate = index + 1;
    if (cost < lowest || (cost === lowest && Math.abs(candidate - original) < Math.abs(best - original))) {
      lowest = cost;
      best = candidate;
    }
  }
  if (best === original) return order;
  others.splice(best, 0, id);
  return others;
}
