// @ts-nocheck — Legacy browser script or shared CommonJS module.
/* oxlint-disable eslint/no-unused-vars */
(async () => {
  const api = window.desket,
    $ = (s) => document.querySelector(s),
    input = $('#message'),
    actionInput = $('#action');
  let state = await api.get(),
    rows = [],
    revision = -1,
    epoch = 0,
    renderKey = '',
    pending = '',
    optimistic = null,
    error = '';
  const pack = await api.characterPack();
  window.renderLongChatPack?.(pack);
  void api.currentRoleTheme?.().then(window.renderLongChatTheme).catch(() => {});
  const roleName = () => pack.presentation?.localized?.[window.desketI18n?.language]?.name || pack.name;

  function labels() {
    const i = window.desketI18n,
      name = roleName();
    document.title = name + ' · ' + (i?.t(($) => $['core-chat-title']) || '对话窗口');
    $('#chat-head').setAttribute('aria-label', i?.t(($) => $['core-chat-expression'], { name }) || name + '当前的表情');
    input.setAttribute('aria-label', i?.t(($) => $['core-chat-message-label'], { name }) || '对' + name + '说的话');
    renderKey = '';
    draw();
  }

  const manifest = await window.desket
    .characterResource('appearance')
    .then((m) => window.DesketComposition.configureManifest(m));
  const avatars = new DesketChatAvatars(manifest, $('#chat-head'));
  await avatars.update(state);
  window.__longChatHead = avatars;
  let clearRevision = state.chatClearRevision;

  function fitInput() {
    for (const field of [input, actionInput]) {
      if (!field) continue;
      const style = getComputedStyle(field),
        line = parseFloat(style.lineHeight) || 26;
      field.style.height = '0px';
      field.style.height = Math.min(line * 4 + 4, Math.max(line * 2 + 4, field.scrollHeight)) + 'px';
    }
  }
  function syncDockSpace() {
    const dock = $('#chat-dock'),
      stage = $('.long-chat-stage');
    if (dock && stage) stage.style.setProperty('--dock-height', Math.ceil(dock.getBoundingClientRect().height) + 'px');
  }
  let inputSizeFrame = 0;
  function scheduleFitInput() {
    if (!inputSizeFrame)
      inputSizeFrame = requestAnimationFrame(() => {
        inputSizeFrame = 0;
        fitInput();
        syncDockSpace();
      });
  }
  // Resize outside the observer callback so input reflow cannot recurse in one frame.
  DesketChatInput.wire($('#form'), () => {
    fitInput();
    syncDockSpace();
  });
  new ResizeObserver(scheduleFitInput).observe($('#chat-dock'));
  window.addEventListener('beforeunload', () => avatars.dispose());
  if (pack.characterId === DesketChatWardrobe.characterId) DesketChatWardrobe.wire($('#form'), manifest, () => state, pack);

  async function remember(row, memoryOwner) {
    if (
      !(await api.confirm(
        window.desketI18n?.t(($) => $['core-chat-remember-confirm']) ||
          '将这条用户消息交给已配置的记忆模型整理？会产生一次请求。',
      ))
    )
      return;
    if (memoryOwner !== state.companion?.memoryOwner || state.companion?.memoryEnabled === false) return;
    try {
      const result = await api.companion('memory:remember', { text: row.text, sourceId: row.id, memoryOwner });
      error =
        result.error ||
        window.desketI18n?.t(($) => $['core-chat-remembered']) ||
        '已整理，可在偏好设置查看记忆及待确认事件。';
    } catch {
      error = window.desketI18n?.t(($) => $['core-chat-remember-error']) || '记忆整理失败';
    }
    render(state);
  }

  function draw() {
    const activePending = state.chatPending || optimistic;
    const isBusy = !!(state.busy || pending);
    const key = JSON.stringify([
      rows.map((r) => r.id),
      activePending?.id,
      activePending?.draft,
      activePending?.text,
      isBusy,
      state.companion?.memoryOwner,
      state.companion?.memoryEnabled,
    ]);
    if (key === renderKey) return;
    renderKey = key;
    const log = $('#conversation'),
      bottom = log.scrollHeight - log.scrollTop - log.clientHeight < 70,
      top = log.scrollTop;
    window.renderLongChatMessages({
      rows,
      name: roleName(),
      busy: isBusy,
      pending: activePending || undefined,
      memoryOwner: state.companion?.memoryOwner,
      memoryEnabled: state.companion?.memoryEnabled,
      remember,
    });
    log.scrollTop = bottom ? log.scrollHeight : top;
    $('#latest').hidden = bottom;
  }

  async function render(next) {
    state = next;
    const i = window.desketI18n;
    if (clearRevision !== state.chatClearRevision) {
      clearRevision = state.chatClearRevision;
      avatars.clear();
    }
    avatars.update(state);
    const isBusy = !!(state.busy || pending);
    $('#send').disabled = state.dialogueEnabled === false || isBusy;
    $('#cancel').hidden = !state.busy;
    $('#settings').hidden = !!(state.ai.baseUrl && state.ai.model);
    $('#status').textContent =
      (typeof error === 'function' ? i?.t(error) : error) ||
      (state.dialogueEnabled === false
        ? i?.t(($) => $['core-chat-disabled']) || '角色对话插件已停用，聊天记录仍可查看。'
        : isBusy
          ? (window.desketChatPhase?.(state.chatPending?.phase) ||
              state.chatPending?.phase ||
              i?.t(($) => $['core-chat-waiting']) ||
              '等待回复') + '…'
          : !state.ai.baseUrl || !state.ai.model
            ? i?.t(($) => $['core-chat-not-configured']) || '聊天需先设置接口，本地互动仍可用。'
            : '');
    $('#form').classList.toggle('error', !!error);
    $('.composer-footer').hidden = !$('#status').textContent && $('#settings').hidden && $('#cancel').hidden;
    $('#form').setAttribute('aria-busy', String(isBusy));
    if (revision !== state.chatRevision) {
      const id = ++epoch;
      const data = await api.chatSession();
      if (id !== epoch) return;
      rows = data.rows;
      revision = data.revision;
      avatars.sync(rows);
    }
    draw();
  }

  function restoreDraftIfEmpty(draft) {
    if (!input.value && !actionInput.value) {
      input.value = draft.dialogue;
      actionInput.value = draft.action;
      window.syncChatActionDraft?.(actionInput.value);
      fitInput();
    }
  }

  $('#form').onsubmit = async (e) => {
    e.preventDefault();
    const draft = DesketChatInput.capture($('#form'));
    if ((!draft.dialogue.trim() && !draft.action.trim()) || state.busy || pending) return;
    let normalized;
    try {
      normalized = DesketChatInput.normalize(draft.payload);
    } catch (err) {
      error = err.message;
      render(state);
      return;
    }
    if (!state.ai.baseUrl || !state.ai.model) {
      error = window.desketI18n?.t(($) => $['core-chat-setup-required']) || '先在偏好设置中填写接口和模型。';
      render(state);
      return;
    }
    error = '';
    pending = 'sending';
    optimistic = { id: 'sending-' + Date.now(), text: normalized.text, draft: '' };
    DesketChatInput.clear($('#form'), draft);
    window.syncChatActionDraft?.(actionInput.value);
    fitInput();
    render(state);
    try {
      const r = await api.chat(draft.payload);
      if (r.error) {
        error = r.error;
        restoreDraftIfEmpty(draft);
      }
    } catch {
      error = window.desketI18n?.t(($) => $['core-chat-disconnected']) || '连接中断，请稍后重试。';
      restoreDraftIfEmpty(draft);
    } finally {
      pending = '';
      optimistic = null;
      await render(await api.get());
      await refreshSessions();
    }
  };

  api.onPresentation?.((update) => avatars.patch(update));
  let surfaceActive = true;
  const playbackActivity = () => (surfaceActive && !document.hidden ? avatars.resume() : avatars.pause());
  api.onSpeech((line) => avatars.receive(line));
  api.onActivity(({ active }) => {
    surfaceActive = active;
    playbackActivity();
  });
  document.addEventListener('visibilitychange', playbackActivity);
  $('#cancel').onclick = () => api.cancelChat();
  $('#close')?.addEventListener('click', () => api.closeLongChat());
  $('#records').onclick = () => api.openPanel('chat');
  $('#settings').onclick = () => api.openPanel('settings');
  $('#latest').onclick = () => {
    $('#conversation').scrollTop = $('#conversation').scrollHeight;
    $('#latest').hidden = true;
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.isComposing) api.closeLongChat();
  });
  window.desketI18n?.on('languageChanged', () => {
    labels();
    void render(state);
  });
  let sessionState = { activeSessionId: '', sessions: [] };
  function syncSessionControls(list) {
    if (!list || !Array.isArray(list.sessions)) return;
    sessionState = list;
    window.renderLongChatSessions?.({
      activeSessionId: list.activeSessionId,
      sessions: list.sessions,
      onSwitch: async (id) => {
        if (!id || id === sessionState.activeSessionId || !api.sessionSwitch) return;
        try {
          const res = await api.sessionSwitch(id);
          if (res?.list) syncSessionControls(res.list);
          if (Array.isArray(res?.rows)) {
            rows = res.rows;
            revision = res.revision ?? revision;
            renderKey = '';
            draw();
          }
        } catch {
          error = ($) => $['core-chat-session-switch-error'];
          render(state);
        }
      },
      onCreate: async () => {
        if (!api.sessionCreate) return;
        try {
          const res = await api.sessionCreate({});
          if (res?.list) syncSessionControls(res.list);
          rows = [];
          renderKey = '';
          draw();
          input.focus();
        } catch {
          error = ($) => $['core-chat-session-create-error'];
          render(state);
        }
      },
      onDelete: async (id) => {
        if (!id || sessionState.sessions.length <= 1 || !api.sessionDelete) return;
        try {
          const res = await api.sessionDelete(id);
          if (res?.list) syncSessionControls(res.list);
          else await refreshSessions();
          if (Array.isArray(res?.rows)) {
            rows = res.rows;
            revision = res.revision ?? revision;
            renderKey = '';
            draw();
          }
        } catch {
          error = ($) => $['core-chat-session-delete-error'];
          render(state);
        }
      },
    });
  }
  async function refreshSessions() {
    if (!api.sessionList) return;
    try {
      syncSessionControls(await api.sessionList());
    } catch {}
  }

  labels();
  api.onUpdate(render);
  await render(state);
  await refreshSessions();
  fitInput();
  syncDockSpace();
  input.focus();
  window.__longChatReady = true;
})();
