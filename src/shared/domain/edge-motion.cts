type ProfileId = 'kumade' | 'tojiro' | 'generic';
type EdgeSide = 'top' | 'bottom' | 'left' | 'right';
type MotionProfile = { label: string; duration: number; power: number; bounces: number };
type MotionSample = {
  phase: 'entering' | 'bouncing' | 'held';
  progress: number;
  inward: number;
  bounce: number;
  done: boolean;
};

(function (root: typeof globalThis, factory: () => EdgeMotionApi) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else Reflect.set(root, 'PetEdgeMotion', api);
})(globalThis, () => {
  const profiles: Readonly<Record<ProfileId, Readonly<MotionProfile>>> = Object.freeze({
    kumade: Object.freeze({ label: '示例角色C · 慢慢加速', duration: 1650, power: 2.4, bounces: 0 }),
    tojiro: Object.freeze({ label: '示例角色B · 快速冲入', duration: 480, power: 2.4, bounces: 2 }),
    generic: Object.freeze({ label: '通用 · 平稳加速', duration: 1250, power: 2.2, bounces: 0 }),
  });
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  function profile(id: string): Readonly<MotionProfile> {
    return Object.hasOwn(profiles, id) ? profiles[id as ProfileId] : profiles.generic;
  }
  function intentDistance(depth: number): number {
    return clamp(depth * 0.45, 32, 80);
  }
  function sample(id: string, side: EdgeSide, elapsed: number, from = 0): MotionSample {
    const selected = profile(id),
      t = clamp(elapsed / selected.duration, 0, 1);
    const progress = from + (1 - from) * Math.pow(t, selected.power);
    if (t < 1) return { phase: 'entering', progress, inward: 0, bounce: 0, done: false };
    const arcs =
      selected.bounces && side === 'bottom'
        ? [
            { duration: 210, height: 13 },
            { duration: 150, height: 6.5 },
          ]
        : [];
    let rest = elapsed - selected.duration;
    for (let index = 0; index < arcs.length; index++) {
      const arc = arcs[index];
      if (rest < arc.duration) {
        const amount = clamp(rest / arc.duration, 0, 1);
        return {
          phase: 'bouncing',
          progress: 1,
          inward: 4 * arc.height * amount * (1 - amount),
          bounce: index + 1,
          done: false,
        };
      }
      rest -= arc.duration;
    }
    return { phase: 'held', progress: 1, inward: 0, bounce: 0, done: true };
  }
  return { profiles, profile, intentDistance, sample };
});

type EdgeMotionApi = {
  profiles: Readonly<Record<ProfileId, Readonly<MotionProfile>>>;
  profile(id: string): Readonly<MotionProfile>;
  intentDistance(depth: number): number;
  sample(id: string, side: EdgeSide, elapsed: number, from?: number): MotionSample;
};
