type RoleState = {
  sceneLocation?: unknown;
  activity?: { until?: number } | null;
  [key: string]: unknown;
};
type RoleSession = { effective(state: RoleState): Record<string, unknown>; location?: unknown };

export function effective(state: RoleState, session: RoleSession | null, now = Date.now()) {
  const stats = session ? session.effective(state) : { ...state };
  const scene = session?.location || state.sceneLocation || 'home';
  const activity = state.activity?.until > now ? state.activity : null;
  return { stats: { ...stats, sceneLocation: scene, activity }, scene, activity };
}
