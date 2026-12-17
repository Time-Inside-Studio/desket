import type { ChatInput, ChatPayload } from '../../shared/scripts/chat-input.cts';
import type { ChatWardrobe, WardrobeManifest, WardrobePack, WardrobeState } from '../../shared/scripts/chat-wardrobe.cts';

type MiniState = WardrobeState & {
  composerDraft?: string;
  composerActionDraft?: string;
  ai: { baseUrl?: string; model?: string };
  chatPending?: { draft?: string; phase?: string };
  journalError?: string;
  appearanceDiagnostic?: { status?: string };
};
type MiniApi = {
  get: () => Promise<MiniState>;
  characterPack: () => Promise<WardrobePack>;
  characterResource: (name: 'appearance') => Promise<WardrobeManifest>;
  currentRoleTheme?: () => Promise<unknown>;
  composerDraft: (draft: { dialogue: string; action: string }) => void;
  composerSize: (size: { height: number }) => void;
  composerReady: () => void;
  chat: (payload: ChatPayload) => Promise<{ error?: string; notice?: string }>;
  cancelChat: () => void;
  closeMini: () => void;
  openPanel: (panel: string) => void;
  openLongChat: () => void;
  onUpdate: (callback: (state: MiniState) => void) => void;
  onComposerFocus: (callback: () => void) => void;
  onActivity: (callback: (activity: { active: boolean }) => void) => void;
};

(async () => {
  const browser = window as typeof window & { desket: MiniApi; DesketChatInput: ChatInput; DesketChatWardrobe: ChatWardrobe; __miniReady: boolean };
  const api = browser.desket, chatInput = browser.DesketChatInput, wardrobe = browser.DesketChatWardrobe;
  const form = document.querySelector<HTMLFormElement>('#form')!;
  const message = form.querySelector<HTMLTextAreaElement>('#message')!;
  const action = form.querySelector<HTMLTextAreaElement>('#action')!;
  const send = form.querySelector<HTMLButtonElement>('#send')!;
  const cancel = form.querySelector<HTMLButtonElement>('#cancel')!;
  const status = form.querySelector<HTMLElement>('#status')!;
  const statusRow = form.querySelector<HTMLElement>('#status-row')!;
  const settings = form.querySelector<HTMLButtonElement>('#settings')!;
  let state = await api.get(), error = '', appearanceNotice = '', pending = '', sizeKey = 0;
  let draftTimer: ReturnType<typeof setTimeout>;
  message.value = state.composerDraft || '';
  action.value = state.composerActionDraft || '';
  const pack = await api.characterPack();
  window.syncChatActionDraft?.(action.value);
  void api.currentRoleTheme?.().then(window.renderMiniTheme).catch(() => {});

  function labels() {
    const translator = window.desketI18n;
    const name = pack.presentation?.localized?.[translator?.language]?.name || pack.name;
    document.title = name + ' · ' + (translator?.t(($) => $['core-toolbar-quick']) || '快速聊天');
    message.placeholder = translator?.t(($) => $['core-chat-message-placeholder'], { name }) || '和' + name + '说点什么……';
    message.setAttribute('aria-label', translator?.t(($) => $['core-chat-message-label'], { name }) || '对' + name + '说的话');
  }
  window.desketI18n?.on('languageChanged', () => { labels(); render(state); });
  labels();

  function draft() {
    clearTimeout(draftTimer);
    api.composerDraft({ dialogue: message.value, action: action.value });
  }
  function size() {
    for (const field of [message, action]) {
      field.style.height = '35px';
      const height = Math.min(81, Math.max(35, field.scrollHeight));
      field.style.height = height + 'px';
      field.style.overflowY = field.scrollHeight > 81 ? 'auto' : 'hidden';
    }
    const height = Math.ceil(form.getBoundingClientRect().height + 6);
    if (sizeKey !== height) { sizeKey = height; api.composerSize({ height }); }
  }
  let sizeFrame = 0;
  function scheduleSize() {
    if (!sizeFrame) sizeFrame = requestAnimationFrame(() => { sizeFrame = 0; size(); });
  }
  window.addEventListener('resize', scheduleSize);
  new ResizeObserver(scheduleSize).observe(form);
  document.fonts.ready.then(scheduleSize);

  function render(next: MiniState) {
    state = next;
    const translator = window.desketI18n, unconfigured = !state.ai.baseUrl || !state.ai.model;
    send.hidden = state.busy;
    send.disabled = state.busy;
    cancel.hidden = !state.busy;
    status.textContent = error || appearanceNotice || (state.busy
      ? (state.chatPending?.draft ? (translator?.t(($) => $['core-chat-draft'], { text: state.chatPending.draft }) || '生成中草稿：' + state.chatPending.draft) : '') ||
        (window.desketChatPhase?.(state.chatPending?.phase) || state.chatPending?.phase || translator?.t(($) => $['core-chat-waiting']) || '等待回复') + '…'
      : unconfigured ? (translator?.t(($) => $['core-chat-not-configured']) || '本地互动可用，聊天需先设置接口。') : state.journalError || '');
    statusRow.hidden = !status.textContent;
    statusRow.classList.toggle('error', !!error || !!state.journalError);
    settings.hidden = !unconfigured;
    size();
  }
  chatInput.wire(form, () => { size(); clearTimeout(draftTimer); draftTimer = setTimeout(draft, 150); });
  if (pack.characterId === wardrobe.characterId) {
    try { wardrobe.wire(form, await api.characterResource('appearance'), () => state, pack); } catch {}
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    const entry = chatInput.capture(form);
    if ((!entry.dialogue.trim() && !entry.action.trim()) || state.busy || pending) return;
    try { chatInput.normalize(entry.payload); } catch (caught) { error = (caught as Error).message; render(state); return; }
    if (!state.ai.baseUrl || !state.ai.model) {
      error = window.desketI18n?.t(($) => $['core-chat-setup-required']) || '先设置接口和模型，就能开始聊天。';
      render(state);
      return;
    }
    pending = 'sending'; error = ''; appearanceNotice = '';
    chatInput.clear(form, entry);
    window.syncChatActionDraft?.(action.value);
    draft();
    render({ ...state, busy: true });
    function restoreDraft() {
      if (!message.value && !action.value) {
        message.value = entry.dialogue; action.value = entry.action;
        window.syncChatActionDraft?.(action.value);
        draft();
      }
    }
    try {
      const result = await api.chat(entry.payload);
      if (result.error) { error = result.error; restoreDraft(); }
      else appearanceNotice = result.notice || '';
    } catch {
      error = window.desketI18n?.t(($) => $['core-chat-disconnected']) || '连接中断，请稍后重试。';
      restoreDraft();
    } finally { pending = ''; render(await api.get()); }
  };
  cancel.onclick = () => api.cancelChat();
  form.querySelector<HTMLButtonElement>('#close')!.onclick = () => { draft(); api.closeMini(); };
  settings.onclick = () => api.openPanel('settings');
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !event.isComposing) { draft(); api.closeMini(); } });
  form.querySelector<HTMLButtonElement>('#open-dialogue')!.onclick = () => { draft(); api.openLongChat(); };
  api.onUpdate((next) => { if (state.appearanceDiagnostic?.status === 'held' && !next.appearanceDiagnostic) appearanceNotice = ''; render(next); });
  api.onComposerFocus(() => { scheduleSize(); message.focus(); });
  api.onActivity((activity) => { if (!activity.active) draft(); else scheduleSize(); });
  render(state);
  message.focus();
  browser.__miniReady = true;
  api.composerReady();
})();
