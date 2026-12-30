const crypto = require('node:crypto');
function registerServiceCommands({
  chatAssist,
  AIProbe,
  handle,
  replyInteraction,
  aiProbes,
  roleDialogue,
  logger,
  VisionConfig,
  listen,
  sendBotMedia,
  promptRules,
  expressionNames,
  windows,
  characterPack,
  settingsVersion,
  dataDir,
  sceneCatalog,
  sceneMedia,
  platformHost,
  operateGuide = (_input?: unknown) => null,
  broadcast = () => {},
  live,
}) {
  handle('guide:operate', (_e, input) => {
    const next = operateGuide(input);
    if (input?.action === 'dismiss') broadcast();
    return next;
  });
  listen('guide:dismiss', (_e, task) => {
    if (typeof task === 'string') {
      operateGuide({ action: 'dismiss', task });
      broadcast();
    }
  });
  for (const [channel, run] of [
    ['ai:models', AIProbe.listModels],
    ['ai:test', AIProbe.testConnection],
    ['ai:vision-test', AIProbe.testVision],
  ])
    handle(channel, async (e, input) => {
      if (e.sender !== live.panel?.webContents) return { error: '请在接口设置面板中操作。' };
      const controller = new AbortController(),
        sender = e.sender;
      aiProbes.get(sender.id)?.abort();
      aiProbes.set(sender.id, controller);
      const cancel = () => controller.abort();
      sender.once('destroyed', cancel);
      try {
        const prepared = AIProbe.prepare(input, live.state.ai, live.key),
          result = await roleDialogue.probe((signal) =>
            run({ ...prepared, logger, signal: AbortSignal.any([signal, controller.signal]) }),
          );
        if (controller.signal.aborted) throw Error('已取消接口检查。');
        const target = VisionConfig.identity({ ...prepared, baseUrl: result.baseUrl }, prepared.key),
          visionTargetUnchanged = target === VisionConfig.identity(prepared, prepared.key);
        if (channel === 'ai:vision-test') {
          live.visionProof = { id: crypto.randomUUID(), target };
          return { ok: true, ...result, visionTargetUnchanged, visionProof: live.visionProof.id };
        }
        return { ok: true, ...result, visionTargetUnchanged };
      } catch (error) {
        return { error: error.message || '接口检查失败，请稍后重试。' };
      } finally {
        sender.removeListener('destroyed', cancel);
        if (aiProbes.get(sender.id) === controller) aiProbes.delete(sender.id);
      }
    });
  listen('ai:cancel', (e) => aiProbes.get(e.sender.id)?.abort());
  handle('companion:run', async (e, command, input) => {
    if (live.clearingChat && command !== 'view') return { error: '正在清理聊天记录，请稍候。' };
    if (
      e.sender !== live.panel?.webContents &&
      !(
        e.sender === live.longChat?.webContents &&
        ['view', 'memory:settings', 'memory:remember', 'memory:undo', 'chat-assist'].includes(command)
      )
    )
      return { error: '请在偏好设置中操作。' };
    if (
      command === 'memory:remember' &&
      e.sender === live.longChat?.webContents &&
      !live.chatSession?.some((r) => r.role === 'user' && r.id === input?.sourceId && r.text === input?.text)
    )
      return { error: '仅可记住所选用户消息。' };
    if (['route:save', 'image:save'].includes(command))
      return { error: '请在“设置 → AI 聊天”保存全局 API 配置，旧角色 API 入口已撤销。' };
    if (command === 'bot:media')
      try {
        return await sendBotMedia();
      } catch (error) {
        return { error: error.message };
      }
    if (['qq:save', 'qq:disable', 'bot:save', 'bot:disable'].includes(command))
      return { error: '请在平台角色设置管理机器人连接。' };
    try {
      if (command === 'chat-assist') return await chatAssist.run(input);
      return await live.companion.command(command, input);
    } catch (error) {
      return { error: error.message || '陪伴操作失败' };
    }
  });
  handle('prompt:rules', (e, role) => {
    if (e.sender !== live.panel?.webContents) return { error: '请在接口设置面板中操作。' };
    try {
      return {
        rules: promptRules.describe(role, {
          config: live.companion.store.data.routes[role],
          labels: expressionNames().data,
          appearance: live.state.settings.sceneAutoBody !== false,
        }),
      };
    } catch (error) {
      return { error: error.message };
    }
  });
  handle('platform:open-management', (e, target: { page?: string; section?: string; traceId?: string } = {}) => {
    if (!windows().some((w) => w && !w.isDestroyed() && w.webContents === e.sender))
      return { error: '请从角色窗口打开管理页面' };
    const page = ['home', 'library', 'settings', 'role', 'graph', 'archive', 'diagnostics'].includes(target.page)
      ? target.page
      : 'role';
    if (page === 'settings' && target.section === 'memory-model' && live.panel?.webContents === e.sender) {
      const panel = live.panel;
      platformHost.openNotebookSettings(panel, () => !live.quitting && live.panel === panel && panel.webContents);
      return { ok: true };
    }
    platformHost.navigate({
      page,
      characterId: characterPack.manifest.characterId,
      version: settingsVersion,
      section: target.section || 'character',
      ...(page === 'diagnostics' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(target.traceId || '')
        ? { traceId: target.traceId }
        : {}),
    });
    return { ok: true };
  });
  handle('ai:save', () => ({ error: '请在“设置 → AI 聊天”保存全局聊天 API，旧角色 API 入口已撤销。' }));
  handle('scene:layout', (event, key, layout) => {
    if (event.sender !== live.sceneWindow?.webContents || typeof key !== 'string' || !/^[a-z0-9.:-]{1,320}$/u.test(key))
      throw Error('无效场景布局');
    const { sceneLayout, sceneryLayerIds } = require('./scene-positions.cjs');
    return sceneLayout(dataDir, key, [characterPack.manifest.characterId, ...sceneryLayerIds], layout);
  });
  handle('scene:context', (event, context) => {
    if (event.sender !== live.sceneWindow?.webContents || !context || typeof context !== 'object' || Array.isArray(context))
      throw Error('无效场景状态');
    const { sceneKey, mark, position, scale } = context;
    const backdrop = live.sceneRestore?.backdrop || sceneCatalog().forLocation(live.sceneContext?.scene);
    const key = backdrop?.id || 'location:' + live.sceneContext?.scene;
    if (!live.sceneRestore || sceneKey !== key) return { ok: false };
    if (typeof mark !== 'string' || mark.length > 40 || /[\u0000-\u001f]/u.test(mark)) throw Error('无效场景点位');
    if (!Array.isArray(position) || position.length !== 2 || !position.every(value => Number.isFinite(value) && Math.abs(value) <= 1)) throw Error('无效场景位置');
    if (!Number.isFinite(scale) || scale < 0.25 || scale > 3) throw Error('无效场景缩放');
    live.sceneRestore.position = { sceneKey, mark, position: [...position], scale };
    return { ok: true };
  });
  handle('scene:backdrop', (event, selection) => {
    if (event.sender !== live.sceneWindow?.webContents || !live.sceneRestore) throw Error('请在自由情景窗口选择背景');
    const catalog = sceneCatalog();
    if (selection === undefined) return catalog.list();
    const automatic = typeof selection?.location === 'string';
    const requested = typeof selection?.sceneId === 'string';
    if (requested) {
      const reply = replyInteraction.current;
      const current = live.sceneRestore.backdrop || catalog.forLocation(live.sceneContext?.scene);
      if (reply?.owner !== live.sceneWindow || reply.source !== 'chat' || reply.id !== selection.replyId ||
          !catalog.exits(current).some(exit => exit.sceneId === selection.sceneId)) throw Error('当前场景无法切换到该地点');
    } else if (!automatic && live.chatController) throw Error('请等待当前回复结束');
    const backdrop = automatic
      ? catalog.forLocation(selection.location)
      : selection === null
        ? null
        : catalog.get(requested ? selection.sceneId : selection);
    if (backdrop) live.sceneRestore.exposeScenery ??= sceneMedia.attach(live.sceneWindow);
    const view = backdrop && {
      id: backdrop.id,
      name: backdrop.name,
      scenery: live.sceneRestore.exposeScenery(backdrop.scenery),
      presentation: backdrop.presentation,
    };
    if (!automatic) {
      if (!requested) live.chatPlayback?.controller?.abort();
      live.sceneRestore.backdrop = backdrop;
      live.sceneRestore.position = null;
    }
    return view;
  });
}
module.exports = { registerServiceCommands };
