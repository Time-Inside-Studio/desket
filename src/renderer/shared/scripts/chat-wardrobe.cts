export type WardrobeAppearance = { outfitNames?: Record<string, string>; restrictedOutfits?: string[] };
export type WardrobeManifest = {
  characterRules?: { appearance?: WardrobeAppearance };
  composition?: { poses?: Record<string, { bodies?: Record<string, unknown> }> };
};
export type WardrobeState = { renderPose?: string; settings: { pose: string }; busy: boolean };
export type WardrobePack = {
  characterId: string;
  name: string;
  presentation?: { localized?: Record<string, { name?: string; labels?: { outfits?: Record<string, string> } }> };
};
type WardrobeCore = {
  characterId: string;
  outfits: (rules?: WardrobeAppearance) => Record<string, string>;
  mentions: (input: unknown, names?: Record<string, string> | null) => boolean;
  interpret: (input: unknown, names?: Record<string, string> | null) => unknown;
  matchesOption: (id: string, name: string, query: string, translated?: string) => boolean;
  insertionFor: (prefix: string) => string;
};
export type ChatWardrobe = Pick<WardrobeCore, 'characterId' | 'outfits' | 'mentions' | 'interpret'> & {
  wire: (form: HTMLFormElement, manifest: WardrobeManifest, getState: () => WardrobeState, pack: WardrobePack) => void;
};

(function (root: typeof globalThis, factory: (core: WardrobeCore) => ChatWardrobe) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./chat-wardrobe-core.js'));
  else Reflect.set(root, 'DesketChatWardrobe', factory(Reflect.get(root, 'DesketChatWardrobeCore')));
})(globalThis, function (core) {
  const { characterId, outfits, mentions, interpret, matchesOption, insertionFor } = core;

  function wire(form: HTMLFormElement, manifest: WardrobeManifest, getState: () => WardrobeState, pack: WardrobePack) {
    const input = form.querySelector<HTMLTextAreaElement>('#message')!;
    const names = outfits(manifest.characterRules?.appearance);
    if (!Object.keys(names).length) return;
    let open = false;
    const typed = () => input.value.slice(0, input.selectionStart).match(/[@\uFF20]([^\s@\uFF20\uFF0C\u3002\uFF01\uFF1F\uFF1B,.!?;]*)$/u);
    const toggle = () => render(!open, typed());
    function render(show: boolean, match?: RegExpMatchArray | null) {
      open = show;
      const state = getState(), pose = state.renderPose || state.settings.pose;
      const available = manifest.composition?.poses?.[pose]?.bodies || {};
      const query = match?.[1]?.normalize('NFKC') || '';
      const translated = pack?.presentation?.localized?.[window.desketI18n?.language]?.labels?.outfits || {};
      const options = show ? Object.entries(names).filter(([id, name]) => matchesOption(id, name, query, Object.hasOwn(translated, id) ? translated[id] : undefined)) : [];
      window.renderChatWardrobe({ open, toggle, options: options.map(([id, name]) => ({
        id, name: Object.hasOwn(translated, id) ? translated[id] : name,
        disabled: !available[id] || state.busy,
        title: !available[id] ? (window.desketI18n?.t(($) => $['core-wardrobe-ui-unavailable']) || '当前姿态无素材') : undefined,
        choose() {
          const end = input.selectionStart, start = end - (match?.[0].length || 0), prefix = input.value.slice(0, start);
          const insertion = insertionFor(prefix);
          input.setRangeText(insertion + '@' + name + ' ', match ? start : input.selectionStart, input.selectionEnd, 'end');
          input.focus();
          render(false);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        },
      })) });
    }
    input.addEventListener('input', () => { const match = typed(); render(!!match, match); });
    window.desketI18n?.on('languageChanged', () => render(open, typed()));
    form.addEventListener('focusout', (event) => { if (open && !form.contains(event.relatedTarget as Node | null)) render(false); });
    form.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !event.isComposing && open) { event.stopPropagation(); render(false); input.focus(); } });
    render(false);
  }
  return { characterId, outfits, mentions, interpret, wire };
});
