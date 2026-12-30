const Assist = require('./core-chat-assist.cjs');
const Transport = require('./model-transport.cjs');
const { effective } = require('./role-context.cjs');

function createChatAssist(ports, platformSettings?) {
  const pending = new Map<string, AbortController>();
  const { replySpeed } = require('./im-chat.cjs');
  const speeds = value => ({ direct: replySpeed(value?.direct), group: replySpeed(value?.group) });
  const suggestions = new Map<string, { key: string; request: Promise<unknown> }>();
  const settings = () => Assist.settings(ports().companion?.store.data.chatAssist ?? platformSettings?.core?.().data.chatAssistDefaults);
  const prompts = () => Assist.prompts({ global: platformSettings?.core().data.chatAssistPrompts,
    character: ports().companion?.store.data.chatAssistPrompts });

  async function run(input) {
    const role = ports();
    const { kind, sessionId, prefix } = input || {};
    if (kind === 'settings') return { settings: settings(), prompts: prompts(), speeds: speeds(platformSettings?.core().data.replySpeeds), primaryModel: role.state?.ai?.model || '' };
    if (kind === 'save') {
      const next = Assist.settings(input.settings);
      const current = prompts();
      const updated = input.prompts ? Assist.prompts(input.prompts) : current;
      if (input.previous && JSON.stringify(Assist.prompts(input.previous)) !== JSON.stringify(current)) {
        throw Error('提示词已在其他窗口修改，请重新打开设置');
      }
      const currentSpeeds = speeds(platformSettings?.core().data.replySpeeds);
      const nextSpeeds = speeds(input.speeds ?? currentSpeeds);
      if (input.previousSpeeds && JSON.stringify(speeds(input.previousSpeeds)) !== JSON.stringify(currentSpeeds)) {
        throw Error('回复速度已在其他窗口修改，请重新打开设置');
      }
      const changed = JSON.stringify(updated.global) !== JSON.stringify(current.global) || JSON.stringify(nextSpeeds) !== JSON.stringify(currentSpeeds);
      const platform = changed && platformSettings?.core();
      if (changed && !platform) throw Error('全局设置暂不可用');
      if (platform) platformSettings.writeCore({ ...platform.data, chatAssistPrompts: updated.global, replySpeeds: nextSpeeds }, platform.revision);
      try {
        role.companion.change(data => { data.chatAssist = next; data.chatAssistPrompts = updated.character; });
      } catch (error) {
        if (platform) platformSettings.writeCore(platform.data, platformSettings.core().revision);
        throw error;
      }
      for (const controller of pending.values()) controller.abort();
      suggestions.clear();
      return { settings: next, prompts: updated, speeds: nextSpeeds };
    }
    if (!['title', 'suggest', 'complete'].includes(kind)) throw Error('对话辅助类型无效');
    const config = role.state.ai;
    if (!config.baseUrl || !config.model) throw Error('请先设置聊天连接');
    const store = role.sessionStore;
    const epoch = role.chatEpoch;
    const target = () => kind === 'title' ? store.list().sessions.find(row => row.id === sessionId) : store.active();
    const session = target();
    if (!session || session.id !== sessionId) throw Error('会话已切换');
    if (session.storyKey) throw Error('原作时间线使用独立对话上下文');
    const { stats } = effective(role.state, role.activeAppearance(), role.platform.now());
    const guidance = prompts();
    const messages = store.readMessages(sessionId, { limit: 12, contextOnly: true });
    if (kind === 'title') {
      const turns = messages.filter(row => row.channel !== 'qq' && row.kind !== 'event');
      const last = turns.at(-1);
      if (last?.role !== 'assistant' || last.incomplete || turns.at(-2)?.role !== 'user' || turns.at(-2).incomplete ||
          (role.chatPending && store.active().id === sessionId)) throw Error('请等待一轮对话结束后再生成标题');
    }
    const body = Assist.prepare({ kind, settings: settings(), prompts: guidance, model: config.model, prefix,
      name: role.characterPack.manifest.name, identity: role.characterProfile?.identity, character: role.state.character,
      stats, appearance: stats.settings || role.state.settings, summary: session.summary, messages });
    const provider = role.managedConfig?.connections.chat.provider || 'chat';
    if (kind === 'suggest') {
      const key = JSON.stringify([session.createdAt, session.messageCount, messages.map(row => row.id),
        config.baseUrl, provider, body.model, guidance.global.suggest, guidance.character.suggest]);
      const cached = suggestions.get(sessionId);
      if (cached?.key === key) return cached.request;
      const entry = { key, request: generate() };
      suggestions.delete(sessionId);
      suggestions.set(sessionId, entry);
      if (suggestions.size > 32) suggestions.delete(suggestions.keys().next().value);
      try { return await entry.request; }
      catch (error) {
        if (suggestions.get(sessionId) === entry) suggestions.delete(sessionId);
        throw error;
      }
    }
    return generate();

    async function generate() {
      const task = kind === 'title' ? `title:${sessionId}` : kind;
      pending.get(task)?.abort();
      const controller = new AbortController();
      pending.set(task, controller);
      try {
        const response = await role.roleDialogue.run(signal => Transport.chatRequest(config.baseUrl, {
          key: role.key, body, signal, role: `chat-assist:${kind}`, provider,
          character: role.characterPack.manifest.characterId || role.characterPack.manifest.name,
          timeoutMs: kind === 'complete' ? 8000 : 20000,
        }), controller.signal);
        if (controller.signal.aborted || role.clearingChat || role.chatEpoch !== epoch ||
            prompts().global[kind] !== guidance.global[kind]) throw Error('已取消对话辅助');
        const current = target();
        if (current?.id !== sessionId || current.createdAt !== session.createdAt || current.messageCount !== session.messageCount ||
            (kind === 'title' && (current.title !== session.title || current.updatedAt !== session.updatedAt))) throw Error('会话已更新');
        const result = Assist.decode(kind, response, prefix);
        if (kind === 'title') {
          store.update(sessionId, result);
          role.chatRevision++;
          role.broadcast();
        }
        return result;
      } finally {
        if (pending.get(task) === controller) pending.delete(task);
      }
    }
  }

  function beforeSend() {
    pending.get('suggest')?.abort();
    pending.get('complete')?.abort();
    if (!settings().title.enabled) return;
    const session = ports().sessionStore.active();
    if (!session.storyKey && session.automaticTitle != null) return session.id;
  }

  return { run, beforeSend };
}

module.exports = { createChatAssist };
