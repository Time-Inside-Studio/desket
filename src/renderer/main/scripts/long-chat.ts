// @ts-nocheck — Legacy browser script or shared CommonJS module.
/* oxlint-disable eslint/no-unused-vars */
async function bindLongChat(api, signal) {
  const $ = (s) => document.querySelector(s),
    input = $('#message'),
    actionInput = $('#action');
  let state = await api.get(),
    rows = [],
    revision = -1,
    epoch = 0,
    renderKey = '',
    switching = false,
    pending = '',
    submission = 0,
    optimistic = null,
    error = '';
  if (signal.aborted) return;
  let assistSettings = null,
    assistEpoch = 0,
    suggestionEpoch = 0,
    completionTimer = 0,
    completionSuffix = '',
    completionPrefix = '',
    composing = false,
    suggestionKey = '';
  let surfaceActive = true, settingsEpoch = 0;
  let sessionState = { activeSessionId: '', sessions: [] };
  const inStory = () => sessionState.sessions.some(item => item.id === sessionState.activeSessionId && item.storyKey);
  const completion = $('#chat-completion');
  const isActive = () => !signal.aborted && surfaceActive && !document.hidden;
  const hasDraft = () => !!(input.value || actionInput.value);
  function clearCompletion() {
    assistEpoch++;
    clearTimeout(completionTimer);
    completionTimer = 0;
    completionSuffix = '';
    completionPrefix = '';
    completion.hidden = true;
    completion.textContent = '';
  }
  function clearSuggestions() {
    suggestionEpoch++;
    suggestionKey = '';
    if (!signal.aborted) window.renderChatSuggestions([]);
  }
  async function loadAssistSettings() {
    const requestEpoch = ++settingsEpoch;
    try {
      const result = await api.companion('chat-assist', { kind: 'settings' });
      if (requestEpoch !== settingsEpoch || !result.settings) return;
      if (JSON.stringify(assistSettings) !== JSON.stringify(result.settings)) {
        assistSettings = result.settings;
        clearCompletion();
        clearSuggestions();
        void requestSuggestions();
      }
    } catch {}
  }
  async function requestSuggestions() {
    if (inStory() || !isActive() || hasDraft() || !assistSettings?.suggest?.enabled || !sessionState.activeSessionId || state.busy || pending) return;
    const lastRow = rows[rows.length - 1];
    if (lastRow && (lastRow.role !== 'assistant' || lastRow.incomplete || lastRow.channel === 'qq')) return;
    const nextSuggestionKey = sessionState.activeSessionId + ':' + (lastRow?.id || 'empty');
    if (suggestionKey === nextSuggestionKey) return;
    clearSuggestions();
    suggestionKey = nextSuggestionKey;
    const requestEpoch = suggestionEpoch, sessionId = sessionState.activeSessionId;
    try {
      const result = await api.companion('chat-assist', { kind: 'suggest', sessionId });
      if (requestEpoch !== suggestionEpoch || sessionId !== sessionState.activeSessionId || state.busy || pending || !isActive() || hasDraft()) return;
      const suggestions = (result.suggestions || []).filter((text) => typeof text === 'string' && text.trim());
      window.renderChatSuggestions(suggestions.map((text) => ({
        text,
        send() {
          if (requestEpoch !== suggestionEpoch || hasDraft() || !isActive()) return;
          input.value = text;
          clearCompletion();
          $('#form').requestSubmit();
        },
      })));
    } catch { if (requestEpoch === suggestionEpoch) suggestionKey = ''; }
  }
  function acceptCompletion() {
    if (!completionSuffix || input.value !== completionPrefix) return;
    input.value += completionSuffix;
    clearCompletion();
    fitInput();
    input.focus();
  }
  input.addEventListener('input', () => {
    if (hasDraft()) clearSuggestions();
    else void requestSuggestions();
    assistEpoch++;
    completionSuffix = '';
    completionPrefix = '';
    completion.hidden = true;
    if (inStory() || completionTimer || composing || !isActive() || !assistSettings?.complete?.enabled || !input.value.trim()) return;
    completionTimer = setTimeout(async () => {
      completionTimer = 0;
      const prefix = input.value, sessionId = sessionState.activeSessionId, requestEpoch = assistEpoch;
      if (composing || !isActive() || !prefix.trim() || !sessionId || input.selectionStart !== prefix.length || input.selectionEnd !== prefix.length) return;
      try {
        const result = await api.companion('chat-assist', { kind: 'complete', sessionId, prefix });
        if (requestEpoch !== assistEpoch || !isActive() || sessionId !== sessionState.activeSessionId || input.value !== prefix || input.selectionStart !== prefix.length || input.selectionEnd !== prefix.length || typeof result.suffix !== 'string' || !result.suffix) return;
        completionPrefix = prefix;
        completionSuffix = result.suffix.slice(0, Math.max(0, input.maxLength - prefix.length));
        if (!completionSuffix) return;
        completion.textContent = completionSuffix + ' / ' + (window.desketI18n?.t(($) => $['core-chat-assist-accept']) || 'Tab');
        completion.hidden = false;
        syncDockSpace();
      } catch {}
    }, 1200);
  });
  actionInput.addEventListener('input', () => {
    if (hasDraft()) clearSuggestions();
    else void requestSuggestions();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Tab' && !event.isComposing && completionSuffix && input.value === completionPrefix && input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
      event.preventDefault();
      acceptCompletion();
    }
  });
  completion.onclick = acceptCompletion;
  input.addEventListener('compositionstart', () => { composing = true; clearCompletion(); });
  input.addEventListener('compositionend', () => {
    composing = false;
    input.dispatchEvent(new Event('input'));
  });
  input.addEventListener('select', () => {
    if (completionSuffix && (input.selectionStart !== input.value.length || input.selectionEnd !== input.value.length)) clearCompletion();
  });
  const pack = await api.characterPack();
  const drafts = api.drafts || new Map();
  const draftKey = id => JSON.stringify([pack.characterId, pack.version ?? pack.packageVersion ?? '', id]);
  if (signal.aborted) return;
  window.renderLongChatPack?.(pack);
  void api.currentRoleTheme?.().then(window.renderLongChatTheme).catch(() => {});
  const roleName = () => pack.presentation?.localized?.[window.desketI18n?.language]?.name || pack.name;

  function labels() {
    const i = window.desketI18n,
      name = roleName();
    document.title = name + ' / ' + (i?.t(($) => $['core-chat-title']) || '对话窗口');
    $('#chat-head')?.setAttribute('aria-label', i?.t(($) => $['core-chat-expression'], { name }) || name + '当前的表情');
    input.setAttribute('aria-label', i?.t(($) => $['core-chat-message-label'], { name }) || '对' + name + '说的话');
    renderKey = '';
    draw();
  }

  let avatars;
  if (!api.textOnly) {
    const manifest = await api.characterResource('appearance').then((m) => window.DesketComposition.configureManifest(m));
    avatars = new DesketChatAvatars(manifest, $('#chat-head'));
    await avatars?.update(state);
    window.__longChatHead = avatars;
    window.addEventListener('beforeunload', () => avatars.dispose());
    if (pack.characterId === DesketChatWardrobe.characterId) DesketChatWardrobe.wire($('#form'), manifest, () => state, pack);
  }
  let clearRevision = state.chatClearRevision;

  function fitInput() {
    for (const field of [input, actionInput]) {
      if (!field) continue;
      const style = getComputedStyle(field),
        line = parseFloat(style.lineHeight) || 26,
        padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      field.style.height = '0px';
      field.style.height = Math.min(line * 4 + padding, Math.max(line * 2 + padding, field.scrollHeight)) + 'px';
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
  const observer = new ResizeObserver(scheduleFitInput);
  observer.observe($('#chat-dock'));
  let sessionRefreshTimer = 0;
  signal.addEventListener('abort', () => {
    observer.disconnect();
    window.renderChatSuggestions([]);
    cancelAnimationFrame(inputSizeFrame);
    clearTimeout(completionTimer);
    clearTimeout(sessionRefreshTimer);
  });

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
      if (result.error) {
        error = result.error;
      } else {
        const outcome = result.rememberResult;
        if (!outcome) {
          error = window.desketI18n?.t(($) => $['core-chat-remember-error']) || '记忆整理失败';
        } else if (outcome.status === 'empty') {
          error = window.desketI18n?.t(($) => $['core-chat-remember-empty']) || '这条消息没有可保存的内容';
        } else if (outcome.status === 'blocked-forgotten') {
          error = window.desketI18n?.t(($) => $['core-chat-remember-forgotten']) || '这条内容曾被遗忘，未自动重新保存';
        } else if (outcome.status === 'saved' && outcome.eventDroppedLimitCount > 0) {
          error = window.desketI18n?.t(($) => $['core-chat-remembered-event-limit']) || '已记住，重要日程已达上限（200 条），日程未加入';
        } else if (outcome.status === 'saved') {
          error = window.desketI18n?.t(($) => $['core-chat-remembered']) || '已整理，可在偏好设置查看记忆及待确认事件';
        } else {
          error = window.desketI18n?.t(($) => $['core-chat-remember-error']) || '记忆整理失败';
        }
      }
    } catch {
      error = window.desketI18n?.t(($) => $['core-chat-remember-error']) || '记忆整理失败';
    }
    render(state);
  }

  function draw() {
    if (signal.aborted) return;
    const activePending = state.chatPending || (state.busy ? {id:'waiting',role:'assistant'} : optimistic);
    const isBusy = !!(state.busy || pending);
    const key = JSON.stringify([
      rows.map((r) => r.id),
      activePending?.id,
      activePending?.draft,
      activePending?.text,
      isBusy,
      state.companion?.memoryOwner,
      state.companion?.memoryEnabled,
      state.companion?.memoryNotice,
      state.companion?.memoryOnline,
      state.showChatDebugInfo,
      sessionState.sessions.find(row => row.id === sessionState.activeSessionId)?.memoryPolicy,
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
      memoryEnabled: state.companion?.memoryEnabled && !sessionState.sessions.some(row => row.id === sessionState.activeSessionId && row.memoryPolicy === 'isolated'),
      memoryNotice: state.companion?.memoryNotice,
      showChatDebugInfo: state.showChatDebugInfo,
      undoMemory: async (id, memoryOwner) => {
        try {
          const result = await api.companion('memory:undo', { id, memoryOwner });
          if (result.error) throw Error(result.error);
        } catch (failure) { error = failure.message; render(state); }
      },
      remember: state.companion?.memoryOnline ? remember : undefined,
    });
    log.scrollTop = bottom ? log.scrollHeight : top;
    $('#latest').hidden = bottom;
  }

  const setupRequired = ($) => $['core-chat-setup-required'];
  async function render(next) {
    if (signal.aborted) return;
    if (next.ai.baseUrl && next.ai.model && error === setupRequired) error = '';
    state = next;
    const i = window.desketI18n;
    if (clearRevision !== state.chatClearRevision) {
      clearRevision = state.chatClearRevision;
      avatars?.clear();
    }
    avatars?.update(state);
    const isBusy = !!(state.busy || pending);
    $('#send').disabled = state.dialogueEnabled === false || switching;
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
    $('#form').setAttribute('aria-busy', String(isBusy));
    if (revision !== state.chatRevision) {
      const id = ++epoch;
      const data = await api.chatSession();
      if (signal.aborted || id !== epoch) return;
      rows = data.rows;
      revision = data.revision;
      avatars?.sync(rows);
      if (sessionState.activeSessionId !== data.sessions?.activeSessionId) {
        clearSuggestions();
        clearCompletion();
      }
      syncSessionControls(data.sessions);
      if (!isBusy) void requestSuggestions();
    }
    const last = rows.at(-1);
    const current = sessionState.sessions.find(row => row.id === sessionState.activeSessionId);
    $('#retry-reply').hidden = isBusy || switching || state.dialogueEnabled === false || last?.role !== 'user' ||
      last.channel === 'qq' || (last.storyKey || '') !== (current?.storyKey || '');
    $('.composer-footer').hidden = !$('#status').textContent && $('#settings').hidden && $('#cancel').hidden && $('#retry-reply').hidden;
    window.renderLongChatRuntimeState?.({
      ready: true,
      aiConfigured: !!(state.ai?.baseUrl && state.ai?.model),
      dialogueEnabled: state.dialogueEnabled !== false,
      messageCount: rows.length,
      memoryEnabled: state.companion?.memoryEnabled,
      memoryOnline: state.companion?.memoryOnline,
    });
    draw();
  }

  function restoreDraftIfEmpty(draft, sessionId) {
    if (sessionId && (sessionState.activeSessionId !== sessionId || signal.aborted)) {
      const key = draftKey(sessionId);
      if (!drafts.has(key)) drafts.set(key, { dialogue: draft.dialogue, action: draft.action });
      return;
    }
    if (!signal.aborted && !input.value && !actionInput.value) {
      input.value = draft.dialogue;
      actionInput.value = draft.action;
      window.syncChatActionDraft?.(actionInput.value);
      fitInput();
    }
  }

  $('#form').onsubmit = async (e) => {
    e.preventDefault();
    const draft = DesketChatInput.capture($('#form'));
    if ((!draft.dialogue.trim() && !draft.action.trim()) || switching) return;
    let normalized;
    try {
      normalized = DesketChatInput.normalize(draft.payload);
    } catch (err) {
      error = err.message;
      render(state);
      return;
    }
    const current = sessionState.sessions.find(row => row.id === sessionState.activeSessionId);
    const local = state.companion?.memoryEnabled && current?.memoryPolicy !== 'isolated' && !current?.storyKey &&
      !normalized.structured && DesketChatInput.memoryIntent(normalized.text);
    if (!local && (!state.ai.baseUrl || !state.ai.model)) {
      error = setupRequired;
      render(state);
      return;
    }
    error = '';
    clearSuggestions();
    clearCompletion();
    const sendingSession = sessionState.activeSessionId;
    drafts.delete(draftKey(sendingSession));
    const request = ++submission;
    pending = 'sending';
    optimistic = { id: 'sending-' + Date.now(), text: normalized.text, draft: '' };
    DesketChatInput.clear($('#form'), draft);
    window.syncChatActionDraft?.(actionInput.value);
    fitInput();
    render(state);
    try {
      const r = await api.chat(draft.payload);
      if (request === submission && r.error) {
        error = r.error;
        if (!r.accepted) restoreDraftIfEmpty(draft, sendingSession);
      }
    } catch {
      if (request !== submission) return;
      error = window.desketI18n?.t(($) => $['core-chat-disconnected']) || '连接中断，请稍后重试。';
      restoreDraftIfEmpty(draft, sendingSession);
    } finally {
      if (request === submission) {
        pending = '';
        optimistic = null;
      }
      if (!signal.aborted) {
        await render(await api.get());
        await refreshSessions();
        void requestSuggestions();
      }
    }
  };

  api.onPresentation?.((update) => avatars.patch(update));
  const playbackActivity = () => {
    if (isActive()) {
      avatars?.resume();
      void requestSuggestions();
    } else {
      avatars?.pause();
      clearSuggestions();
      clearCompletion();
    }
  };
  api.onSpeech?.((line) => avatars.receive(line));
  api.onActivity?.(({ active }) => {
    surfaceActive = active;
    playbackActivity();
  });
  document.addEventListener('visibilitychange', playbackActivity, { signal });
  $('#retry-reply').onclick = async () => {
    const last = rows.at(-1);
    if (pending || state.busy || switching || last?.role !== 'user') return;
    const request = ++submission;
    pending = 'sending';
    error = '';
    render(state);
    try {
      const result = await api.chat({ retryId: last.id });
      if (request === submission && result.error) error = result.error;
    } catch {
      if (request === submission) error = ($) => $['core-chat-disconnected'];
    } finally {
      if (request === submission) pending = '';
      if (!signal.aborted) await render(await api.get());
    }
  };
  $('#cancel').onclick = () => api.cancelChat();
  $('#close')?.addEventListener('click', () => api.closeLongChat());
  $('#records').onclick = () => api.openPanel('chat');
  $('#settings').onclick = () => { storeDraft(); api.openPanel('chat-setup'); };
  $('#latest').onclick = () => {
    $('#conversation').scrollTop = $('#conversation').scrollHeight;
    $('#latest').hidden = true;
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented && !api.textOnly) api.closeLongChat();
  }, { signal });
  const languageChanged = () => {
    labels();
    void render(state);
  };
  window.desketI18n?.on('languageChanged', languageChanged);
  signal.addEventListener('abort', () => window.desketI18n?.off('languageChanged', languageChanged));
  function storeDraft() {
    if (!sessionState.activeSessionId) return;
    const key = draftKey(sessionState.activeSessionId);
    if (hasDraft()) drafts.set(key, { dialogue: input.value, action: actionInput.value });
    else drafts.delete(key);
  }
  signal.addEventListener('abort', storeDraft);
  function syncSessionControls(list) {
    if (signal.aborted || !list || !Array.isArray(list.sessions)) return;
    if (sessionState.activeSessionId !== list.activeSessionId) {
      storeDraft();
      const saved = drafts.get(draftKey(list.activeSessionId));
      if (sessionState.activeSessionId || !hasDraft()) {
        input.value = saved?.dialogue || '';
        actionInput.value = saved?.action || '';
        window.syncChatActionDraft?.(actionInput.value);
        fitInput();
      }
    }
    sessionState = list;
    window.renderLongChatSessions?.({
      activeSessionId: list.activeSessionId,
      activeMessageSessionId: list.activeMessageSessionId,
      activeMessageSessionMode: list.activeMessageSessionMode,
      botSessionId: list.botSessionId,
      botSessionMode: list.botSessionMode,
      botAvailable: list.botAvailable,
      contextMessages: list.contextMessages,
      sessions: list.sessions,
      storyChoices: list.storyChoices,
      storyError: list.storyError,
      onImported: refreshSessions,
      onStory: async (key) => {
        clearSuggestions();
        clearCompletion();
        try {
          const next = await api.sessionStory(list.activeSessionId, key);
          if (sessionState.activeSessionId === list.activeSessionId) syncSessionControls(next);
        } catch {
          error = ($) => $['core-story-unavailable'];
          render(state);
        }
      },
      onSwitch: async (id) => {
        if (switching || pending || state.busy || !id || id === sessionState.activeSessionId || !api.sessionSwitch) return;
        switching = true;
        try {
          clearSuggestions();
          clearCompletion();
          const res = await api.sessionSwitch(id);
          if (signal.aborted) return;
          if (res?.list) syncSessionControls(res.list);
          if (Array.isArray(res?.rows)) {
            rows = res.rows;
            revision = res.revision ?? revision;
            renderKey = '';
            draw();
            void requestSuggestions();
          }
        } catch {
          error = ($) => $['core-chat-session-switch-error'];
          render(state);
        } finally {
          switching = false;
        }
      },
      onPolicy: async (memoryPolicy) => {
        if (switching || pending || state.busy) return;
        switching = true;
        try {
          const res = await api.sessionUpdate({ id: list.activeSessionId, patch: { memoryPolicy } });
          if (!signal.aborted) syncSessionControls(res.list);
          draw();
        } catch (failure) {
          error = failure.message;
          render(state);
        } finally { switching = false; }
      },
      onCreate: async (temporary = false) => {
        if (switching || pending || state.busy || !api.sessionCreate) return;
        switching = true;
        try {
          clearSuggestions();
          clearCompletion();
          const res = await api.sessionCreate(temporary ? { memoryPolicy: 'isolated' } : {});
          if (signal.aborted) return;
          if (res?.list) syncSessionControls(res.list);
          rows = [];
          renderKey = '';
          draw();
          void requestSuggestions();
          input.focus();
        } catch {
          error = ($) => $['core-chat-session-create-error'];
          render(state);
        } finally {
          switching = false;
        }
      },
      onDelete: async (id, forget) => {
        if (switching || pending || state.busy || !id || sessionState.sessions.length <= 1 || !api.sessionDelete) return;
        switching = true;
        try {
          clearSuggestions();
          clearCompletion();
          const res = await api.sessionDelete(forget ? { id, forget } : id);
          if (signal.aborted) return;
          if (res?.list) syncSessionControls(res.list);
          else await refreshSessions();
          drafts.delete(draftKey(id));
          if (Array.isArray(res?.rows)) {
            rows = res.rows;
            revision = res.revision ?? revision;
            renderKey = '';
            draw();
            void requestSuggestions();
          }
        } catch {
          error = ($) => $['core-chat-session-delete-error'];
          render(state);
        } finally {
          switching = false;
        }
      },
      onTitle: async (sessionId) => {
        try {
          const result = await api.companion('chat-assist', { kind: 'title', sessionId });
          if (result.error) throw Error(result.error);
          await refreshSessions();
          return sessionState.sessions.find((item) => item.id === sessionId)?.title;
        } catch (failure) {
          error = failure.message || (($) => $['core-chat-assist-error']);
          render(state);
          return undefined;
        }
      },
      onRename: async (id, title) => {
        if (switching || pending || state.busy || !id || !title.trim() || !api.sessionUpdate) return;
        switching = true;
        try {
          const res = await api.sessionUpdate({ id, patch: { title: title.trim() } });
          if (!signal.aborted && res?.list) syncSessionControls(res.list);
        } catch (failure) {
          error = failure.message || (($) => $['core-chat-session-switch-error']);
          render(state);
        } finally {
          switching = false;
        }
      },
      onPin: async (id, pinned) => {
        if (switching || pending || state.busy || !id || !api.sessionUpdate) return;
        switching = true;
        try {
          const res = await api.sessionUpdate({ id, patch: { pinned } });
          if (!signal.aborted && res?.list) syncSessionControls(res.list);
        } catch (failure) {
          error = failure.message || (($) => $['core-chat-session-switch-error']);
          render(state);
        } finally {
          switching = false;
        }
      },
      onActiveMessage: async (id, mode) => {
        try {
          await api.sessionActive?.(id === null ? { mode: 'last-used' } : { id, mode });
          await refreshSessions();
        } catch {
          error = ($) => $['core-chat-session-active-message-error'];
          render(state);
        }
      },
      onBotSession: async (id, mode) => {
        try {
          await api.sessionBot(id === null ? { mode: 'last-used' } : { id, mode });
          await refreshSessions();
        } catch {
          error = ($) => $['core-chat-session-bot-error'];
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
  await loadAssistSettings();
  if (signal.aborted) return;
  window.addEventListener('chat-assist-saved', (event) => {
    settingsEpoch++;
    assistSettings = event.detail;
    clearCompletion();
    clearSuggestions();
    void requestSuggestions();
  }, { signal });
  window.addEventListener('focus', () => { void loadAssistSettings(); }, { signal });
  const unsubscribe = api.onUpdate((next) => {
    void render(next);
    clearTimeout(sessionRefreshTimer);
    sessionRefreshTimer = setTimeout(() => void refreshSessions(), 500);
  });
  signal.addEventListener('abort', () => unsubscribe?.());
  await render(api.textOnly ? await api.get() : state);
  if (signal.aborted) return;
  await refreshSessions();
  if (signal.aborted) return;
  void requestSuggestions();
  fitInput();
  syncDockSpace();
  input.focus();
  if (!window.inbox) {
    window.__desketCanRelease = () =>
      !switching && !pending && !hasDraft() && !drafts.size && !document.querySelector('[role="dialog"]');
  }
  window.__longChatReady = true;
}
if (window.inbox) {
  window.bindLongChat = bindLongChat;
  window.dispatchEvent(new Event('inbox-ready'));
} else {
  void bindLongChat(window.desket, new AbortController().signal);
}
