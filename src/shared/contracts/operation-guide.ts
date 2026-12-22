export const goals = ['desktop', 'chat', 'explore'] as const;
export const tasks = ['import', 'models', 'sync', 'editor', 'sound', 'desktop'] as const;
export type GuideGoal = (typeof goals)[number];
export type GuideTask = (typeof tasks)[number];
export type GuidePreferences = {
  home: 'new' | GuideGoal | 'complete' | 'skipped';
  dismissed: GuideTask[];
};
export type GuideAction =
  | { action: 'read' | 'skip' | 'replay' | 'finish' }
  | { action: 'choose'; goal: GuideGoal }
  | { action: 'dismiss'; task: GuideTask };

export function initialGuide(): GuidePreferences {
  return { home: 'new', dismissed: [] };
}

export function changeGuide(previous: GuidePreferences, input: GuideAction): GuidePreferences {
  switch (input.action) {
    case 'read':
      return previous;
    case 'skip':
      return { ...previous, home: 'skipped' };
    case 'finish':
      return { ...previous, home: 'complete' };
    case 'replay':
      return { home: 'desktop', dismissed: [] };
    case 'choose':
      if (goals.includes(input.goal)) return { ...previous, home: input.goal };
      break;
    case 'dismiss':
      if (tasks.includes(input.task))
        return { ...previous, dismissed: [...new Set([...previous.dismissed, input.task])] };
      break;
  }
  throw Error('invalid-guide-action');
}

export function validGuide(value: GuidePreferences): boolean {
  return (
    !!value &&
    ['new', 'complete', 'skipped', ...goals].includes(value.home) &&
    Array.isArray(value.dismissed) &&
    value.dismissed.every((task) => tasks.includes(task))
  );
}
