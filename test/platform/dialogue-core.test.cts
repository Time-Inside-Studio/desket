const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sendChat } = require('../../dist/runtime/plugins/dialogue-transaction.cjs');

function fixture(replyTurn) {
  const stored = [], spoken = [], pending = [], requests = [];
  let sequence = 0;
  const session = { id: 'session-1', memoryPolicy: 'timeline', timelineOrder: 2, summary: '' };
  const role = {
    platform: { now: () => 1000, newId: () => `message-${++sequence}` },
    state: { settings: {}, ai: { baseUrl: 'https://example.test', model: 'model', notes: 'ai notes' }, character: { notes: 'character notes' }, history: [] },
    characterPack: { manifest: { name: '角色' } }, characterProfile: {},
    worldbook: { snapshot: () => ({ entries: [{ content: 'worldbook' }] }) },
    sessionStore: { active: () => session, append: (id, rows, options) => stored.push({ id, rows, options }) },
    replyInteraction: { exclusive: () => false, clear() {} },
    companion: {
      noteUser() {}, memories: () => [], prepareMemories: async () => [],
      async generateTurn(input, generate) {
        requests.push(input);
        input.onStage('generating');
        const text = await generate({ signal: input.signal, turnPlan: null });
        return { text, plan: null, presentation: [] };
      },
      commitMood() {}, afterChat() {},
    },
    AI: { endpoint() {}, replyTurn },
    Presentation: { validate() {} }, Mood: { localPresentation: () => [] },
    Canon: { VERSION: 1, fallbackText: 'fallback' },
    S: { sleeping: () => false }, careEnabled: true,
    ensureDesktopAppearance: () => null, activeAppearance: () => null,
    chatDelivery: () => 'desktop', ensureChatSession() {}, sceneStats: () => ({ sceneLocation: 'home' }),
    chatSession: [], chatRevision: 0, chatEpoch: 0, chatPending: null, chatController: null,
    broadcast() { pending.push(this.chatPending ? { ...this.chatPending } : null); },
    writeJournal() {}, journalContext: () => ({}), speak: (message, delivery) => spoken.push({ message, delivery }),
    smoke: true,
  };
  return { role, stored, spoken, pending, requests };
}

test('desktop sendChat persists, publishes and clears its pending state', async () => {
  const harness = fixture(async request => {
    assert.equal(request.config.worldbook.entries[0].content, 'worldbook');
    assert.equal(request.config.notes, 'ai notes\ncharacter notes');
    request.onDelta('你');
    request.onResult({ status: 'ok', sourceIds: ['source'] });
    return '你好';
  });
  const result = await sendChat(harness.role, '早上好');
  assert.equal(result.ok, true);
  assert.equal(result.text, '你好');
  assert.equal(harness.stored.length, 1);
  assert.equal(harness.stored[0].id, 'session-1');
  assert.deepEqual(harness.stored[0].rows.map(row => [row.role, row.text]), [['user', '早上好'], ['assistant', '你好']]);
  assert.deepEqual(harness.stored[0].options.contextTexts, ['早上好', '你好']);
  assert.deepEqual(harness.role.state.history, [{ role: 'user', content: '早上好' }, { role: 'assistant', content: '你好' }]);
  assert.equal(harness.spoken.length, 1);
  assert.equal(harness.spoken[0].message.text, '你好');
  assert.equal(harness.spoken[0].message.source, 'chat');
  assert.equal(harness.spoken[0].delivery, 'desktop');
  assert.ok(harness.pending.some(value => value?.phase === 'generating'));
  assert.equal(harness.role.chatPending, null);
  assert.equal(harness.role.chatController, null);
  assert.equal(harness.pending.at(-1), null);
});

test('text-only chat shares history and bypasses desktop appearance, waking and speech', async () => {
  const { role, stored, spoken } = fixture(async () => '晚安');
  role.S.sleeping = () => true;
  role.ensureDesktopAppearance = () => assert.fail('desktop appearance');
  Object.assign(role, { doAction: () => assert.fail('wake') });
  const result = await sendChat(role, '晚安', { textOnly: true });
  assert.equal(result.ok, true);
  assert.equal(stored[0].rows[1].text, '晚安');
  assert.equal(role.state.history.length, 2);
  assert.deepEqual(spoken, []);
});

test('desktop sendChat cancellation leaves no stored or spoken reply', async () => {
  let entered, release;
  const started = new Promise(resolve => { entered = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  const harness = fixture(async request => {
    request.onDelta('正在回复');
    entered();
    await blocked;
    return '迟到的回复';
  });
  const controller = new AbortController();
  const sending = sendChat(harness.role, '你好', {}, controller.signal);
  await started;
  assert.equal(harness.role.chatPending.draft, '正在回复');
  controller.abort();
  release();
  assert.deepEqual(await sending, { error: '已取消这次对话。' });
  assert.deepEqual(harness.stored, []);
  assert.deepEqual(harness.role.state.history, []);
  assert.deepEqual(harness.role.chatSession, []);
  assert.deepEqual(harness.spoken, []);
  assert.equal(harness.role.chatPending, null);
  assert.equal(harness.role.chatController, null);
  assert.equal(harness.pending.at(-1), null);
});
