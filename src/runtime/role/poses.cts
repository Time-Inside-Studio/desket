type PoseSettings = { pose: string; outfit: string; behaviorMode: string };
type PoseSession = {
  settings: PoseSettings;
  locks: { pose: boolean };
  poseOwned: boolean;
  body: { arousal: string; surface: string };
};
type PoseOverride = { pose: string } | null;
interface PosePorts {
  live: {
    state: { settings: PoseSettings };
    desktopSession: PoseSession | null;
    sceneSession: PoseSession | null;
    sceneWindow: unknown;
    drag: { active: boolean; pose: string } | null;
    edgePeek: PoseOverride;
    headSeatVisual: PoseOverride;
    worldVisual: PoseOverride;
    sceneRestore: PoseOverride;
    portraitPose: string | null;
  };
  art: { poses: Record<string, { bodies: Record<string, unknown> }> };
  dialogueComposition: {
    defaults: { pose: string };
    poseSettings(edits: unknown, settings: PoseSettings, pose: string): unknown;
  };
  appearanceSnapshot(): { appearanceEdits: unknown };
  S: { sleeping(state: { settings: PoseSettings }): boolean };
  canEdgePose(pose: string): boolean;
  poseHold: { get(now: number): string | null };
  clock?: () => number;
}

function createPoses({
  live,
  art,
  dialogueComposition,
  appearanceSnapshot,
  S,
  canEdgePose,
  poseHold,
  clock = Date.now,
}: PosePorts) {
  function compatiblePose(pose: string) {
    const session = live.desktopSession && !live.sceneSession ? live.desktopSession : live.sceneSession,
      settings = session?.settings || live.state.settings;
    if (session?.locks.pose) return settings.pose;
    return art.poses[pose]?.bodies[settings.outfit] &&
      dialogueComposition.poseSettings(appearanceSnapshot().appearanceEdits, settings, pose)
      ? pose
      : settings.pose;
  }
  function currentPose() {
    return compatiblePose(requestedPose());
  }
  function requestedPose() {
    if (S.sleeping(live.state))
      return art.poses.sitting?.bodies[live.state.settings.outfit] ? 'sitting' : dialogueComposition.defaults.pose;
    if (live.drag?.active) return live.drag.pose;
    if (live.edgePeek) return live.edgePeek.pose;
    if (live.headSeatVisual) return live.headSeatVisual.pose;
    if (live.worldVisual?.pose && canEdgePose(live.worldVisual.pose)) return live.worldVisual.pose;
    const held = poseHold.get(clock());
    if (held) return held;
    if (live.sceneWindow)
      return live.sceneSession?.settings.pose || live.sceneRestore?.pose || live.state.settings.pose;
    if (
      live.desktopSession &&
      (live.desktopSession.poseOwned ||
        live.desktopSession.body.arousal !== 'normal' ||
        live.desktopSession.body.surface !== 'dry')
    )
      return live.desktopSession.settings.pose;
    return live.state.settings.behaviorMode === 'free'
      ? live.portraitPose || live.state.settings.pose
      : live.state.settings.pose;
  }
  return { currentPose, compatiblePose };
}
module.exports = { createPoses };
