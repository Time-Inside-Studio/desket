function registerLibraryCommands({
  handle,
  cancelTouchLibrary,
  scheduleTouchLibrary,
  broadcast,
  TouchCache,
  touchSetup,
  clipboard,
  live,
}) {
  handle('journal:list', async (_e, query) => {
    try {
      return await live.journal.list(query && typeof query === 'object' ? query : {});
    } catch {
      return { items: [], cursor: null, revision: live.journal.revision, error: '手记暂时无法读取，请稍后重试。' };
    }
  });
  const libraryHandle = (name, fn) =>
    handle(name, (e, input) => {
      if (e.sender !== live.panel?.webContents) throw new Error('仅可在设置面板管理台词库。');
      try {
        live.touchGenerator.rollover();
        return fn(input);
      } catch (error) {
        return { error: error.message || '台词库操作失败。' };
      }
    });
  libraryHandle('library:list', (query) => live.touchLibrary.list(query && typeof query === 'object' ? query : {}));
  libraryHandle('library:settings', (input) => {
    live.touchLibrary.settings(input);
    if (!input.enabled) cancelTouchLibrary();
    scheduleTouchLibrary();
    broadcast();
    return { ok: true };
  });
  libraryHandle('library:review', (input) => {
    live.touchLibrary.review(input?.ids, input?.action);
    broadcast();
    return { ok: true };
  });
  libraryHandle('library:local-get', (input) => live.touchLibrary.localBank(input?.comboId, input?.part, live.state));
  libraryHandle('library:local-save', (input) => {
    const combo = TouchCache.catalog.find((row) => row.id === input?.comboId);
    if (combo?.restricted && !live.state.settings.adultMode) throw new Error('请先开启成人素材。');
    live.touchLibrary.saveLocal(input);
    broadcast();
    return { ok: true };
  });
  libraryHandle('library:edit', (input) => {
    live.touchLibrary.edit(input);
    broadcast();
    return { ok: true };
  });
  libraryHandle('library:generate', () => {
    if (live.suspended) return { error: '系统暂停时不能生成候选。' };
    if (!live.state.ai.baseUrl || !live.state.ai.model) return { error: '请先保存接口地址和模型。' };
    if (!live.touchLibrary.data.settings.enabled) return { error: '请先启用并保存每日生成设置。' };
    live.touchGenerator.run(touchSetup(), Date.now(), { retryFailed: true }).catch(() => broadcast());
    broadcast();
    return { ok: true };
  });
  handle('clipboard:write', (_e, text) => {
    if (typeof text !== 'string' || text.length > 40000) return { error: '内容过长。' };
    clipboard.writeText(text);
    return { ok: true };
  });
}
module.exports = { registerLibraryCommands };
