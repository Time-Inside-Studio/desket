export const QUICK_MENU_ACTIONS = ['wardrobe', 'chat', 'longChat', 'feed', 'rest', 'journal', 'hide'] as const;
export type QuickMenuAction = (typeof QUICK_MENU_ACTIONS)[number];

export const DEFAULT_QUICK_MENU: readonly QuickMenuAction[] = Object.freeze([
  'wardrobe',
  'chat',
  'feed',
  'rest',
  'hide',
]);

export const MIN_QUICK_MENU_ITEMS = 0;
export const MAX_QUICK_MENU_ITEMS = 6;

export function isQuickMenuAction(value: unknown): value is QuickMenuAction {
  return typeof value === 'string' && (QUICK_MENU_ACTIONS as readonly string[]).includes(value);
}

export function validateQuickMenu(value: unknown): QuickMenuAction[] {
  if (!Array.isArray(value) || value.length < MIN_QUICK_MENU_ITEMS || value.length > MAX_QUICK_MENU_ITEMS) {
    throw Error('快捷菜单功能块数量须在 0 至 6 项之间');
  }
  const seen = new Set<string>();
  const result: QuickMenuAction[] = [];
  for (const item of value) {
    if (!isQuickMenuAction(item) || seen.has(item)) {
      throw Error('快捷菜单功能块无效或重复');
    }
    seen.add(item);
    result.push(item);
  }
  return result;
}

export function normalizeQuickMenu(value: unknown): QuickMenuAction[] {
  if (value === undefined || value === null) {
    return [...DEFAULT_QUICK_MENU];
  }
  try {
    return validateQuickMenu(value);
  } catch {
    return [...DEFAULT_QUICK_MENU];
  }
}
