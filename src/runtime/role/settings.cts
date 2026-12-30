function createSettings({
  S,
  Canon,
  lifecycle,
  persist,
  broadcast,
  roleDialogue,
  replyInteraction,
  setSettings,
  resetChatContext,
  syncFloats,
  showToolbar,
  live,
}) {
  function hydrateManagedConfig(next) {
    if (Array.isArray(next.quickMenu)) live.quickMenu = [...next.quickMenu];
    live.state.settings = S.validateSettings(next.settings, live.state.settings);
    live.state.character = { ...next.character };
    live.state.story = Canon.companionStory(next.story);
    const chat = next.connections.chat;
    live.state.ai = {
      ...live.state.ai,
      ...next.persona,
      provider: chat.provider || 'chat',
      inlinePresentation: next.connections.presentation?.inlinePresentation === true,
      baseUrl: chat.enabled ? chat.baseUrl : '',
      model: chat.model,
      prompt: chat.prompt,
      maxOutputTokens: chat.maxOutputTokens,
      sampling: chat.sampling,
      reasoningEffort: chat.reasoningEffort,
      vision: chat.vision,
      visionVerified: chat.visionVerified,
      visionTarget: chat.visionTarget,
    };
    live.key = chat.key;
    live.keyPersisted = !!live.key && !next.view.connections.find((c) => c.id === chat.connectionId)?.sessionOnly;
    if (live.companion) {
      let targetChanged = false;
      live.companion.store.change((d) => {
        const storeHash = require('./companion-store.cjs').hash;
        const oldTarget = d.onlineChat !== false && d.routes.memory.enabled && d.routes.memory.model && d.routes.memory.baseUrl
          ? storeHash(JSON.stringify([d.routes.memory.baseUrl, d.routes.memory.model]))
          : '';
        for (const role of ['presentation', 'memory']) {
          const row = next.connections[role];
          d.routes[role] = {
            ...d.routes[role],
            provider: row.provider,
            baseUrl: row.baseUrl,
            model: row.model,
            enabled: row.enabled,
            prompt: row.prompt,
            maxOutputTokens: row.maxOutputTokens,
            timeoutMs: row.timeoutMs,
          };
        }
        d.proactiveConfig = next.proactive;
        const image = next.connections.image;
        d.image = { baseUrl: image.enabled ? image.baseUrl : '', model: image.model };
        if (d.platformAutomaticMemory !== next.automaticMemory) d.automaticMemory = next.automaticMemory;
        d.platformAutomaticMemory = next.automaticMemory;
        const newTarget = !!chat.enabled && d.routes.memory.enabled && d.routes.memory.model && d.routes.memory.baseUrl
          ? storeHash(JSON.stringify([d.routes.memory.baseUrl, d.routes.memory.model]))
          : '';
        targetChanged = oldTarget !== newTarget;
        if (targetChanged || !chat.enabled || !d.routes.memory.enabled) {
          if (d.memoryContextConsent !== undefined) {
            delete d.memoryContextConsent;
            require('./core-memory-runtime.cjs').clearPendingContext(d);
          }
        }
        if (!d.automaticMemory || !d.routes.memory.enabled || !chat.enabled || d.memoryConsent !== newTarget) {
          d.pending = [];
          if (d.pendingRefs !== undefined) d.pendingRefs = [];
          if (d.pendingUncollected !== undefined) d.pendingUncollected = 0;
          d.memoryPaused = false;
          if (!chat.enabled || !d.routes.memory.enabled || targetChanged) {
            delete d.memoryConsent;
            delete d.memoryContextConsent;
            require('./core-memory-runtime.cjs').clearPendingContext(d);
          }
        }
        d.onlineChat = !!chat.enabled;
        const q = next.connections.qq,
          adapter = require('./bot-adapters.cjs').create(q.adapter);
        d.qq = adapter.config(
          {
            ...next.qq,
            enabled: !!q.enabled && !!q.connectionId && !!next.qq.binding,
            appId: q.appId ?? '',
            baseUrl: q.baseUrl || 'http://127.0.0.1:3000',
            eventPort: q.eventPort,
          },
          next.qq,
        );
        const botSecrets = { get: (role) => (role === 'qq-events' ? q.eventSecret : q.key) };
        if (!adapter.bound(d.qq, botSecrets)) {
          d.qq.binding = '';
          d.qq.self = '';
          d.qq.enabled = false;
          d.qq.proactive = false;
        }
      });
      if (targetChanged || !chat.enabled || !live.companion.store.data.routes.memory.enabled) {
        live.companion.clearDeliveredProposal?.();
      }
    }
    live.managedConfig = next;
  }
  async function applyManagedConfig(next, previous, options: { performanceOnly?: boolean; sizeOnly?: boolean } = {}) {
    if (live.quitting || lifecycle?.signal.aborted) throw Error('角色已停止接收设置');
    if (options.sizeOnly) {
      const height = next.settings.height;
      if (live.textOnly) live.state.settings.height = height;
      else if (height !== live.state.settings.height) {
        live.applyingManagedSettings = true;
        try {
          const result = setSettings({ height }, { explicitResize: true });
          if (result?.error) throw Error(result.error);
        } finally {
          live.applyingManagedSettings = false;
        }
      }
      for (const config of [live.managedConfig, live.lastAppliedConfig]) {
        if (config) config.settings.height = height;
      }
      if (live.saveError) throw Error(live.saveError);
      return;
    }
    if (options.performanceOnly) {
      live.state.settings = S.validateSettings({ performanceMode: next.settings.performanceMode }, live.state.settings);
      live.managedConfig = next;
      live.lastAppliedConfig = next;
      persist();
      if (live.saveError) throw Error(live.saveError);
      broadcast();
      return;
    }
    if (
      JSON.stringify(previous?.connections.chat) !== JSON.stringify(next.connections.chat) ||
      JSON.stringify(previous?.connections.presentation) !== JSON.stringify(next.connections.presentation) ||
      JSON.stringify(previous?.proactive?.reality) !== JSON.stringify(next.proactive?.reality) ||
      JSON.stringify(previous?.persona) !== JSON.stringify(next.persona) ||
      JSON.stringify(previous?.character) !== JSON.stringify(next.character) ||
      JSON.stringify(previous?.story) !== JSON.stringify(next.story) ||
      JSON.stringify(previous?.settings) !== JSON.stringify(next.settings) ||
      JSON.stringify(previous?.view.worldbook) !== JSON.stringify(next.view.worldbook)
    )
      roleDialogue.invalidate();
    const oldQQ = live.companion?.store.data.qq,
      changedQQ =
        JSON.stringify(previous?.connections.qq) !== JSON.stringify(next.connections.qq) ||
        JSON.stringify(previous?.qq) !== JSON.stringify(next.qq);
    const careChanged = JSON.stringify(previous?.proactive) !== JSON.stringify(next.proactive);
    if (
      careChanged ||
      JSON.stringify(previous?.connections.chat) !== JSON.stringify(next.connections.chat) ||
      JSON.stringify(previous?.connections.qq) !== JSON.stringify(next.connections.qq) ||
      JSON.stringify(previous?.qq) !== JSON.stringify(next.qq)
    )
      live.companion?.proactiveService()?.cancel(live.companion, '设置已改变，旧候选已取消');
    if (
      previous?.connections.chat.enabled !== next.connections.chat.enabled ||
      JSON.stringify(previous?.connections.memory) !== JSON.stringify(next.connections.memory) ||
      previous?.automaticMemory !== next.automaticMemory
    ) {
      live.companion?.clearDeliveredProposal?.();
      live.companion?.cancel('memory', 'mutation');
    }
    if (changedQQ) await live.companion?.qq?.stop();
    S.advance(live.state);
    const patch = Object.fromEntries(
      Object.entries(next.settings).filter(
        ([key, value]) => JSON.stringify(value) !== JSON.stringify(previous?.settings[key]),
      ),
    );
    live.applyingManagedSettings = true;
    try {
      // Runtime pose changes are transient. Only changed preferences are applied.
      const current = live.state.settings;
      hydrateManagedConfig(next);
      if (careChanged) live.companion?.proactiveService()?.reschedule(live.companion);
      if (!live.textOnly) live.state.settings = current;
      if (!live.textOnly && Object.keys(patch).length) {
        if (replyInteraction.exclusive()) throw Error('设置已保存；当前互动结束后重新打开角色应用外观偏好');
        setSettings(patch);
      }
      if (JSON.stringify(previous?.story) !== JSON.stringify(next.story)) {
        resetChatContext();
        live.chatPlayback?.controller?.abort();
        live.chatEpoch++;
        live.chatController?.abort();
      }
      if (oldQQ && changedQQ) await live.companion.qq?.start();
      persist();
      if (live.saveError) throw Error(live.saveError);
      live.lastAppliedConfig = next;
      if (!live.textOnly && JSON.stringify(previous?.quickMenu) !== JSON.stringify(next.quickMenu)) {
        if (Array.isArray(next.quickMenu) && next.quickMenu.length > 0 && !live.state.settings.toolbarAutoHide) {
          showToolbar?.(true);
        } else {
          syncFloats?.();
        }
      }
      broadcast();
    } finally {
      live.applyingManagedSettings = false;
    }
  }
  return { hydrateManagedConfig, applyManagedConfig };
}
module.exports = { createSettings };
