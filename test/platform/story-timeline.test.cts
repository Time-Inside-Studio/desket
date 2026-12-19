const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { compileTimeline } = require('../../dist/runtime/core-story-timeline.cjs');
const { registerChatCommands } = require('../../dist/runtime/platform/chat-commands.cjs');
const { ProfileDatabase } = require('../../dist/runtime/platform/profile-database.cjs');
const { SessionStore } = require('../../dist/runtime/session-store.cjs');
const { sendChat } = require('../../dist/runtime/plugins/dialogue-transaction.cjs');
const { generateDialogue } = require('../../dist/runtime/model-dialogue.cjs');
const timeline = require('../../docs/story-examples/romance-branches/timeline.json');
const card = require('../../docs/story-examples/romance-branches/story-states.json');
const story = compileTimeline(timeline).bind(card, card.characterId);

test('story visibility follows ancestry, knowledge and keyword gates', () => {
  assert.deepEqual(story.resolve().eventIds, []);
  assert.deepEqual(story.resolve('friends', '礼物').entryIds, ['old-strap']);
  assert.ok(!story.resolve('friends').eventIds.includes('gift'));
  assert.deepEqual(story.resolve('rain').entryIds, []);
  assert.deepEqual(story.resolve('rain', '背带').entryIds, ['blue-strap']);
  assert.deepEqual(story.resolve('dating').entryIds, ['meetup']);
  assert.deepEqual(story.resolve('exhibit').entryIds, []);
  assert.equal(story.resolve('exhibit').context.relationship, '双方约定做朋友');
  assert.ok(!story.resolve('exhibit').eventIds.includes('accepted'));
  assert.throws(() => story.resolve('missing'));
  for (const mutate of [
    data => data.nodes[1].parentId = 'dating',
    data => data.nodes[2].eventIds.push('introduction'),
    data => data.events[3].knowledge[0].knownFrom = 'before',
    data => data.entries[0].visibility.route = 'love',
    data => data.entries[0].sourceIds = ['missing'],
  ]) {
    const data = structuredClone(timeline);
    mutate(data);
    assert.throws(() => compileTimeline(data));
  }
  assert.throws(() => compileTimeline(timeline).bind({ ...card, timelineId: 'other' }, card.characterId));
});

test('role tab includes route ancestors, state changes and the first disclosure, independent of voice', () => {
  const data = structuredClone(timeline);
  const actor = structuredClone(card);
  actor.routeIds = ['love'];
  actor.states = actor.states.filter(row => ['before', 'declined'].includes(row.nodeId));
  for (const event of data.events) {
    event.knowledge = [{ entityId: data.playerId, knownFrom: event.knowledge[0].knownFrom }];
  }
  const bound = compileTimeline(data).bind(actor, actor.characterId);
  assert.deepEqual(bound.choices.filter(row => !row.related).map(row => row.id), ['exhibit']);
  assert.equal(bound.choices.find(row => row.id === 'friends').highlight, undefined);
  data.events.find(event => event.id === 'rejected').knowledge.push({ entityId: actor.entityId, knownFrom: 'exhibit' });
  const later = compileTimeline(data).bind(actor, actor.characterId);
  assert.ok(later.choices.find(row => row.id === 'exhibit').related);
  assert.equal(later.choices.find(row => row.id === 'declined').highlight, undefined);
  assert.ok(later.choices.find(row => row.id === 'exhibit').highlight);
  assert.deepEqual(later.resolve('before').context.voice, later.resolve('dating').context.voice);
  assert.equal(later.resolve('before').context.voice.sourceIds, undefined);
  assert.throws(() => compileTimeline(data).bind({ ...actor, routeIds: ['missing'] }, actor.characterId));
  assert.throws(() => compileTimeline(data).bind({ ...actor, voice: { ...actor.voice, sourceIds: ['unknown'] } }, actor.characterId));
  assert.throws(() => compileTimeline(data).bind({ ...actor, voice: { ...actor.voice, examples: [] } }, actor.characterId));
  delete actor.voice;
  delete actor.routeIds;
  const legacy = compileTimeline(data).bind(actor, actor.characterId);
  assert.equal(legacy.resolve('before').context.voice, undefined);
  assert.deepEqual(legacy.choices.filter(row => row.related).map(row => row.id), ['before', 'declined', 'exhibit']);
});

test('desktop story jumps preserve a single transcript and resume isolated context across reopen', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-story-'));
  const file = path.join(dir, 'profile.db');
  const profile = { profileId: 'p', characterId: card.characterId, name: '小春' };
  let database = new ProfileDatabase(file);
  t.after(() => {
    database.close();
    assert.equal(path.dirname(fs.realpathSync(dir)), fs.realpathSync(os.tmpdir()));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let store = new SessionStore(database, profile);
  store.update('default', { summary: '日常摘要' });
  const handlers = new Map();
  const frontendRouting = { streaming: true, failover: true, fallbackModel: 'backup', fallback: { key: 'test-backup-key' } };
  const role = {
    managedConfig: { connections: { chat: { frontendRouting, timeoutMs: 60000 } } },
    currentStory: () => story, get sessionStore() { return store; },
    characterPack: { manifest: { name: '小春' } }, platform: { now: Date.now, newId: () => crypto.randomUUID() },
    state: { ai: { model: 'mock', persona: '常驻人设' }, history: [{ role: 'user', content: '日常记录' }] },
    chatEpoch: 0, chatRevision: 0, chatController: null as AbortController | null,
    chatSession: [], replyInteraction: { exclusive: () => false, clear() {} },
    Canon: { VERSION: 1 }, chatDelivery() {}, broadcast() {}, ensureChatSession() {}, activeAppearance: () => null,
    writeJournal() {}, journalContext() {}, Presentation: { validate() {} },
    companion: {
      noteUser() {}, generateTurn: (args, run) => run(args),
      prepareMemories() { throw Error('daily memory read'); }, afterChat() { throw Error('daily memory write'); },
    },
    AI: {
      endpoint() {},
      async replyTurn(input) {
        assert.deepEqual(input.config.frontendRouting, frontendRouting);
        assert.equal(input.timeoutMs, 60000);
        const text = await generateDialogue(input, {
          canon: { normalizeContext: () => ({}), validateResponse: () => ({ ok: true }) },
          persona: {}, mood: { instruction: () => '' }, now: Date.now, note() {},
          text: { truncate: value => value, diagnostic: () => ({}) },
          request: async body => {
            assert.doesNotMatch(JSON.stringify(body), /test-backup-key/);
            prompts.push(JSON.stringify(body.messages));
            return { choices: [{ message: { content: '收到' } }] };
          },
        });
        return { text };
      },
    },
  };
  const prompts = [];
  registerChatCommands({
    handle: (name, handler) => handlers.set(name, handler), store: () => store, currentStory: role.currentStory,
    cancelPending() { role.chatEpoch++; role.chatController?.abort(); }, advanceRevision: () => ++role.chatRevision,
    broadcast() {},
  });
  const jump = key => handlers.get('session:story')({}, { id: 'default', key });
  const choose = node => jump(story.choices.find(item => item.id === node).key);
  const send = async value => {
    const response = await sendChat(role, value, { textOnly: true }, new AbortController().signal);
    assert.ok(response.ok, response.error);
  };
  assert.throws(() => jump('unknown'));
  choose('dating');
  await send('约定暗号是风铃');
  choose('friends');
  await send('礼物？');
  assert.ok(prompts[1].includes(card.voice.examples[0].line));
  assert.ok(prompts[1].includes(card.voice.catchphrases[0]));
  assert.doesNotMatch(prompts[1], /风铃|蓝色|约会|告白|日常记录|常驻人设|日常摘要/);
  choose('exhibit');
  await send('你好');
  assert.doesNotMatch(prompts[2], /风铃|恋人|约会|底片/);
  choose('dating');
  database.close();
  database = new ProfileDatabase(file);
  store = new SessionStore(database, profile);
  await send('暗号呢');
  assert.match(prompts[3], /风铃/);
  assert.match(prompts[3], /旧书店/);
  assert.doesNotMatch(prompts[3], /摄影展|礼物？/);
  assert.equal(store.readMessages().length, 8);
  assert.deepEqual(store.historyForContext(), []);
  assert.deepEqual(store.readMessages('default', { contextOnly: true }), []);
  // A late provider reply must not publish into the newly selected node.
  const started = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<{ text: string }>();
  role.AI.replyTurn = () => {
    started.resolve();
    return delayed.promise;
  };
  const pending = sendChat(role, '旧节点的问题', { textOnly: true }, new AbortController().signal);
  await started.promise;
  choose('before');
  delayed.resolve({ text: '旧节点的回答' });
  assert.ok((await pending).error);
  assert.equal(store.readMessages().length, 8);
  assert.equal(role.chatSession.length, 8);
  jump(null);
  assert.equal(store.active().storyKey, undefined);
  assert.equal(store.active().summary, '日常摘要');
  assert.equal(role.state.history[0].content, '日常记录');
});
