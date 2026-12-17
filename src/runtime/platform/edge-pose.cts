type EdgeSettings = { outfit: string; adultMode?: boolean };
type EdgeEdits = { assetPrivacy?: Record<string, boolean> };
type EdgeArt = {
  poses: Record<string, { bodies: Record<string, unknown> } | undefined>;
  assets: Record<string, { restricted?: boolean } | undefined>;
};
type EdgeComposition = {
  poseSettings(edits: EdgeEdits, settings: EdgeSettings, pose: string): EdgeSettings | null;
  resolve(appearance: { composition: EdgeArt }, settings: EdgeSettings, pose: string): { body: string };
  resolveEdit(edits: EdgeEdits, settings: EdgeSettings, outfit: string, pose: string): unknown;
  projectRestricted(edits: EdgeEdits, project: unknown): boolean;
};
type EdgePoseRequest = {
  pose: string;
  active?: { locks: { pose: boolean }; settings: { pose: string } } | null;
  art: EdgeArt;
  edits(): EdgeEdits;
  settings(): EdgeSettings;
  composition: EdgeComposition;
};

function canEdgePose({ pose, active, art, edits, settings, composition }: EdgePoseRequest): boolean {
  if (active?.locks.pose && pose !== active.settings.pose) return false;
  const info = art.poses[pose], currentEdits = edits();
  const selectedSettings = composition.poseSettings(currentEdits, settings(), pose);
  if (!selectedSettings || !info?.bodies[selectedSettings.outfit]) return false;
  const { body } = composition.resolve({ composition: art }, selectedSettings, pose);
  if (!selectedSettings.adultMode && (art.assets[body]?.restricted || currentEdits.assetPrivacy?.[body])) return false;
  const project = composition.resolveEdit(currentEdits, selectedSettings, selectedSettings.outfit, pose);
  return !project || !!selectedSettings.adultMode || !composition.projectRestricted(currentEdits, project);
}

module.exports = { canEdgePose };
