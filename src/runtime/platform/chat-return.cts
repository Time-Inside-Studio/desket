const { randomUUID } = require('node:crypto');

// The renderer gets a one-use reference. Drafts and session identity stay in the source.
function createChatReturn({ navigate, hidden }) {
  let pending;
  function open(window, currentSession, source = 'chat') {
    if (!window || window.isDestroyed() || hidden() || !window.isVisible()) return;
    const session = currentSession();
    if (!session) return;
    const token = randomUUID();
    pending?.forget();
    const events = ['hide', 'closed', 'minimize'];
    const forget = () => {
      if (pending?.token !== token) return;
      for (const name of events) window.removeListener(name, forget);
      pending = undefined;
    };
    pending = { window, currentSession, session, token, forget, source };
    for (const name of events) window.once(name, forget);
    navigate({ page: 'settings', section: (source === 'notebook' ? 'memory-model:' : 'chat-setup:') + token });
  }
  function finish(token, source = 'chat') {
    if (!pending || pending.token !== token || pending.source !== source) return false;
    const { window, currentSession, session, forget } = pending;
    forget();
    if (hidden() || window.isDestroyed() || !window.isVisible() || window.isMinimized()) return false;
    if (currentSession() !== session) return false;
    window.focus();
    return true;
  }
  return { open, finish, openNotebook: (window, current) => open(window, current, 'notebook') };
}
module.exports = { createChatReturn };
