const clamp = (v: number) => Math.max(0, Math.min(1, v)),
  smooth = (v: number) => {
    v = clamp(v);
    return v * v * (3 - 2 * v);
  };
const durations = { generic: 650, tojiro: 530, kumade: 1300 };
function sample(id: string, elapsed: number) {
  if (!Object.hasOwn(durations, id)) throw Error('此角色没有冒头效果');
  if (elapsed < 180) return { phase: 'hidden', reveal: 0, inward: 0, done: false };
  let t = elapsed - 180,
    reveal = 1,
    inward = 0,
    phase = 'emerging';
  if (id === 'generic') reveal = smooth(t / durations.generic);
  else if (id === 'tojiro') {
    reveal = 1 - Math.pow(1 - clamp(t / 280), 3);
    if (t >= 280 && t < 530) {
      phase = 'bounce';
      const second = t >= 420,
        u = clamp((t - (second ? 420 : 280)) / (second ? 110 : 140));
      inward = (second ? 4 : 8) * 4 * u * (1 - u);
    }
  } else if (t < 450) reveal = 0.5 * smooth(t / 450);
  else if (t < 630) {
    phase = 'retreat';
    reveal = 0.5 - 0.25 * smooth((t - 450) / 180);
  } else if (t < 750) {
    phase = 'hesitate';
    reveal = 0.25;
  } else reveal = 0.25 + 0.75 * smooth((t - 750) / 550);
  const done = t >= durations[id];
  return { phase: done ? 'held' : phase, reveal, inward, done };
}
module.exports = { sample, durations, delay: 180 };
