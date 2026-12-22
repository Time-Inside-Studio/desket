import type { GuideGoal, GuidePreferences } from '../../../../shared/contracts/operation-guide';
import type { WorkspaceView } from './model';

export function freshWorkspace(
  view: Pick<
    WorkspaceView,
    'error' | 'historyError' | 'libraryAvailable' | 'items' | 'launchHistory' | 'instances' | 'extensions'
  >,
) {
  return (
    !view.error &&
    !view.historyError &&
    view.libraryAvailable !== false &&
    !view.items.length &&
    !view.launchHistory?.length &&
    !view.instances.length &&
    !view.extensions?.length
  );
}

export function activeGoal(preferences: GuidePreferences | null, fresh: boolean): GuideGoal | null {
  const goal = preferences?.home;
  if (!goal || goal === 'skipped' || goal === 'complete') return null;
  if (goal === 'new') return fresh ? 'desktop' : null;
  return goal;
}

export type GuideInstance = {
  instanceId: string;
  visible?: boolean;
  surface?: string;
  minimized?: boolean;
  lockPosition?: boolean;
  clickThrough?: boolean;
};
// Only the exact instance shown by the adjacent launch card can satisfy this step.
export function homeStep(goal: GuideGoal, hasCharacter: boolean, instance?: GuideInstance, chatReady?: boolean) {
  if (goal === 'explore') return 'explore';
  if (!hasCharacter) return 'install';
  if (!instance) return 'launch';
  if (instance.surface === 'scene') return 'scene';
  if (!instance.visible || instance.minimized) return 'restore';
  if (goal === 'desktop' && (instance.lockPosition || instance.clickThrough)) return 'restricted';
  if (goal === 'desktop') return 'interact';
  return chatReady ? 'talk' : 'setup';
}

export function pairingStep(
  status: { pending?: unknown; paired: boolean; needsReview: boolean; pairingPhase?: string; invite?: unknown },
  draft: boolean,
) {
  if (status.pending || status.pairingPhase === 'connecting') return 1;
  if (status.needsReview) return 2;
  if (status.invite) return 1;
  if (!status.paired) return 0;
  return draft ? 2 : null;
}
