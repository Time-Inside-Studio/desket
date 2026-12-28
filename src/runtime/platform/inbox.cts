const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ChatRepository } = require('./chat-repository.cjs');

function createInbox({
  BrowserWindow,
  ipcMain,
  dialog,
  app,
  root,
  rendererPage,
  appearance,
  colors,
  caption,
  settings,
  launch,
  chat,
  controller,
  activity,
  navigate,
  openChatSettings,
  chatsHidden = () => false,
  chatVisibility,
  native,
  onClosed,
}) {
  let window, loading, selected, textRuntime, unsubscribe;
  let transition = Promise.resolve();
  function serialize(task) {
    const result = transition.then(task);
    transition = result.catch(() => {});
    return result;
  }
  function emit(channel, data?) {
    if (window && !window.isDestroyed()) window.webContents.send(channel, data);
  }
  function changed() {
    if (selected && !settings.liveRoles.has(selected.instanceId)) {
      selected = null;
      emit('inbox:detached');
    }
    emit('inbox:changed');
  }
  async function release() {
    unsubscribe?.();
    unsubscribe = null;
    selected = null;
    if (!textRuntime) return;
    const result = await textRuntime.stop({ confirmed: true });
    if (!result.closed) throw Error('聊天档案保存失败，请重试');
    textRuntime = null;
  }
  // Transfer the profile lease before an explicit launch from the library or tray.
  function stopTextRole(characterId?: string) {
    return serialize(async () => {
      if (!textRuntime || (characterId && textRuntime.context.pack.characterId !== characterId)) return;
      if (selected?.sending) throw Error('请等待当前回复完成，或在聊天窗口取消回复');
      await release();
      emit('inbox:detached');
    });
  }
  async function select(characterId, groupId) {
    if (selected?.sending) await selected.sending.catch(() => {});
    const active = chat().service.active?.id;
    if (groupId !== active && chat().inboxActive?.()) {
      const answer = await dialog.showMessageBox(window, {
        type: 'question', message: native($ => $['native-end-group-switch']),
        buttons: [native($ => $['native-confirm-continue']), native($ => $['native-confirm-cancel'])], cancelId: 1,
      });
      if (answer.response !== 0 || chatsHidden() || active !== chat().service.active?.id) return { cancelled: true };
    }
    if (groupId !== active) chat().stopInbox();
    await release();
    if (!characterId) return null;
    const roster = chat().directory.rows('window', null, { avatars: false, fresh: true });
    const role = roster.find((row) => row.characterId === characterId);
    const { canManage, instances } = controller.view();
    if (!role || !canManage) throw Error('角色列表已更新，请重新选择');
    const running = instances.find((row) => row.characterId === characterId && row.leaseHeld);
    if (running && running.phase !== 'running') throw Error('角色正在切换，请稍后重试');
    const instanceId = running?.instanceId || randomUUID();
    if (!running) {
      textRuntime = launch({ characterId, version: role.version, instanceId });
      const status = await textRuntime.ready;
      if (status.phase !== 'ready') {
        await release();
        throw Error('聊天档案打开失败，请检查角色包和档案');
      }
    }
    const live = settings.liveRoles.get(instanceId);
    if (!live?.inbox) {
      await release();
      throw Error('角色已停止，请重新选择');
    }
    const token = randomUUID();
    selected = { instanceId, token, live };
    let revision;
    unsubscribe = live.inbox.subscribe((state) => {
      emit('inbox:state', { token, state });
      if (revision !== state.chatRevision) {
        revision = state.chatRevision;
        emit('inbox:changed');
      }
    });
    return { token };
  }
  function list() {
    const roles = chat()
      .directory.rows('window', null, { fresh: true })
      .map((role) => {
        const latest = role.profileId && new ChatRepository(settings.database, role.profileId).latestMessage();
        return { ...role, ...latest };
      });
    const activeGroupId = chat().service.active?.id || null;
    const groups = chat().store.data.sessions.map((row) => {
      const last = row.lines.at(-1);
      return {
        id: row.id,
        topic: row.topic,
        names: row.participants.map((person) => person.name),
        memberIds: row.participants.map((person) => person.characterId),
        status: row.status,
        active: row.id === activeGroupId,
        time: last?.time || row.started,
        preview: last && last.name + '：' + last.text.slice(0, 120),
      };
    });
    return { roles, groups };
  }
  const groupActions = new Set([
    'view',
    'scenario-stage-focus',
    'start',
    'stop',
    'insert',
    'resume',
    'rename',
    'ack',
    'retry-round',
    'summary',
    'confirm',
    'delete',
  ]);
  ipcMain.handle(
    'inbox:command',
    async (
      event,
      name,
      input: {
        characterId?: string;
        profileId?: string;
        sessionId?: string;
        time?: number;
        groupId?: string;
        message?: string;
        token?: string;
        name?: string;
        value?: { id?: string; ids?: string[]; topic?: string };
      } = {},
    ) => {
      if (
        !window ||
        window.isDestroyed() ||
        event.sender !== window.webContents ||
        event.senderFrame !== window.webContents.mainFrame
      )
        throw Error('无效聊天窗口');
      const ticket = activity.enter({ read: ['list', 'appearance', 'direct'].includes(name), form: false });
      try {
        if (name === 'appearance') return appearance();
        if (name === 'list') return list();
        if (name === 'select') return await serialize(() => select(input?.characterId, input?.groupId));
        if (name === 'close') return window.close();
        if (name === 'library') {
          navigate({ page: 'library' });
          return;
        }
        if (name === 'settings') {
          const origin = selected;
          if (!origin || input.token !== origin.token) return;
          openChatSettings(window, () => selected === origin && settings.liveRoles.get(origin.instanceId) === origin.live && origin.live.inbox.sessionId());
          return;
        }
        if (name === 'confirm') {
          const result = await dialog.showMessageBox(window, {
            type: 'question',
            message: String(input.message).slice(0, 1000),
            buttons: [native(($) => $['native-confirm-continue']), native(($) => $['native-confirm-cancel'])],
            cancelId: 1,
          });
          return result.response === 0;
        }
        if (name === 'purge') {
          return await serialize(async () => {
            if (input.groupId) {
              const row = chat().store.data.sessions.find((item) => item.id === input.groupId);
              const last = row?.lines.at(-1);
              if (!row || last?.time !== input.time) throw Error('聊天已更新，请刷新列表后重试');
              return chat().command('delete', { id: input.groupId }, ticket, window);
            }
            const role = chat().directory.rows('window', null, { avatars: false, fresh: true })
              .find((item) => item.characterId === input.characterId);
            if (!role || role.profileId !== input.profileId) throw Error('角色列表已更新，请重新选择');
            const store = new (require('../session-store.cjs').SessionStore)(settings.database, role);
            const active = store.active();
            const latest = new ChatRepository(settings.database, role.profileId).latestMessage();
            if (active.id !== input.sessionId || latest?.time !== input.time) throw Error('聊天已更新，请刷新列表后重试');
            const messages = store.readMessages(input.sessionId, { limit: 0 });
            const live = settings.getLive?.(role.characterId, role.version);
            if (live?.inbox?.clearSessionMemories) live.inbox.clearSessionMemories(input.sessionId, messages.map((row) => row.id), false);
            else if (!live) {
              const runtime = launch({ characterId: role.characterId, version: role.version, instanceId: randomUUID() });
              await runtime.ready;
              const result = await runtime.stop();
              if (!result.closed) throw Error('聊天档案保存失败，请重试');
            }
            if (store.list().sessions.length === 1) store.create();
            store.remove(input.sessionId);
            return { ok: true };
          });
        }
        if (name === 'group' && groupActions.has(input.name)) {
          if (input.name === 'scenario-stage-focus' && (!input.value?.id || chat().service.active?.id !== input.value.id)) return { ok: false };
          const params =
            input.name === 'start'
              ? { surface: 'window', ids: input.value.ids, topic: input.value.topic }
              : input.value;
          const source = window;
          const run = () => chat().command(input.name, params, ticket, source);
          return await (input.name === 'start' ? serialize(run) : run());
        }
        if (name === 'direct' && selected && input.token === selected.token) {
          const { live } = selected;
          if (settings.liveRoles.get(selected.instanceId) !== live) throw Error('会话已切换');
          const current = selected;
          const run = () =>
            live.run(() =>
              require('./request-budget.cjs').foreground(() => live.inbox.command(input.name, input.value, window, () => selected === current)),
            );
          if (input.name !== 'chat:send') return await run();
          const sending = current.sending = run();
          try {
            return await sending;
          } finally {
            if (current.sending === sending) current.sending = null;
          }
        }
        throw Error('会话已切换');
      } finally {
        ticket.close();
      }
    },
  );
  app.once('will-quit', () => ipcMain.removeHandler('inbox:command'));

  function setAppearance(mode) {
    if (!window || window.isDestroyed()) return;
    window.setBackgroundColor(colors[mode].color);
    window.setWindowButtonsTheme?.(mode);
    emit('panel:appearance', mode);
  }
  async function show() {
    if (!window || window.isDestroyed()) {
      const mode = appearance();
      const created = new BrowserWindow({
        title: 'Desket',
        width: 1040,
        height: 750,
        minWidth: 760,
        minHeight: 510,
        show: false,
        autoHideMenuBar: true,
        backgroundColor: colors[mode].color,
        ...caption(mode),
        webPreferences: {
          preload: path.join(root, 'dist/host/pet-preload.cjs'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          additionalArguments: ['--desket-inbox'],
        },
      });
      window = created;
      created.setWindowButtonsTheme?.(mode);
      created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      created.webContents.on('will-navigate', (event) => event.preventDefault());
      created.once('closed', () => {
        if (window !== created) return;
        window = null;
        chat()?.stopInbox();
        void serialize(release).then(onClosed, () => navigate({ page: 'library' }));
      });
      loading = created.loadFile(rendererPage('long-chat.html')).catch((error) => {
        created.destroy();
        throw error;
      });
    }
    const source = window;
    await loading;
    if (window !== source || source.isDestroyed()) return { cancelled:true };
    if (chatsHidden()) {
      chatVisibility.deferShow(source);
      return { deferred:true };
    }
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return { ok: true };
  }
  return { show, setAppearance, changed, stopTextRole, hasTextRole: () => !!textRuntime,
    close: () => serialize(release), get: () => window };
}
module.exports = { createInbox };
