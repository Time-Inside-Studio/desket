export const goals = ['desktop', 'chat', 'explore'] as const;
export const homeStates = ['new', ...goals, 'complete', 'skipped'] as const;
export const tasks = [
  'import',
  'ai-choice',
  'models',
  'wardrobe',
  'quick-chat',
  'long-chat',
  'memory',
  'pure-chat',
  'sync-hint',
  'sync',
  'editor',
  'sound',
  'desktop',
  'defaults',
] as const;
export const guideModules = ['install', 'ai', 'companion', 'long-chat', 'pure-chat', 'sync'] as const;
export type GuideGoal = (typeof goals)[number];
export type GuideTask = (typeof tasks)[number];
export type GuideModule = (typeof guideModules)[number];
export const moduleTasks: Record<GuideModule, readonly GuideTask[]> = {
  install: ['import'],
  ai: ['ai-choice', 'models'],
  companion: ['wardrobe', 'quick-chat', 'desktop', 'sound'],
  'long-chat': ['long-chat', 'memory'],
  'pure-chat': ['pure-chat'],
  sync: ['sync-hint', 'sync'],
};
export type GuidePreferences = {
  home: (typeof homeStates)[number];
  dismissed: GuideTask[];
};
export type GuideAction =
  | { action: 'read' | 'skip' | 'replay' | 'finish' }
  | { action: 'replay-module'; module: GuideModule }
  | { action: 'choose'; goal: GuideGoal }
  | { action: 'dismiss'; task: GuideTask }
  | { action: 'dev'; flag: 'reset' }
  | { action: 'dev'; flag: 'home'; value: GuidePreferences['home'] }
  | { action: 'dev'; flag: GuideTask; value: boolean };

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
    case 'replay-module':
      if (guideModules.includes(input.module)) {
        const cleared = new Set<GuideTask>(moduleTasks[input.module]);
        const dismissed = previous.dismissed.filter((task) => !cleared.has(task));
        const home =
          input.module === 'install' || input.module === 'companion'
            ? 'desktop'
            : input.module === 'ai'
              ? 'chat'
              : previous.home === 'skipped'
                ? 'complete'
                : previous.home;
        return { home, dismissed };
      }
      break;
    case 'choose':
      if (goals.includes(input.goal)) return { ...previous, home: input.goal };
      break;
    case 'dismiss':
      if (tasks.includes(input.task))
        return { ...previous, dismissed: [...new Set([...previous.dismissed, input.task])] };
      break;
    case 'dev':
      if (input.flag === 'reset') return initialGuide();
      if (input.flag === 'home') {
        if (homeStates.includes(input.value)) return { ...previous, home: input.value };
      } else if (tasks.includes(input.flag) && typeof input.value === 'boolean') {
        if (!input.value) return changeGuide(previous, { action: 'dismiss', task: input.flag });
        return { ...previous, dismissed: previous.dismissed.filter((task) => task !== input.flag) };
      }
      break;
  }
  throw Error('invalid-guide-action');
}

export function validGuide(value: GuidePreferences): boolean {
  return (
    !!value &&
    homeStates.includes(value.home) &&
    Array.isArray(value.dismissed) &&
    value.dismissed.every((task) => tasks.includes(task))
  );
}
