const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { listenLoopback } = require('../../tools/loopback-port.cts');
const { compileTimeline } = require('../../dist/runtime/core-story-timeline.cjs');
const { registerChatCommands } = require('../../dist/runtime/platform/chat-commands.cjs');
const { ProfileDatabase } = require('../../dist/runtime/platform/profile-database.cjs');
const { SessionStore } = require('../../dist/runtime/session-store.cjs');
const { sendChat } = require('../../dist/runtime/plugins/dialogue-transaction.cjs');
const { generateDialogue } = require('../../dist/runtime/model-dialogue.cjs');
const { createCanon } = require('../../dist/runtime/canon-factory.cjs');
const { createMood } = require('../../dist/runtime/mood-plan-factory.cjs');
const { Companion } = require('../../dist/runtime/companion-runtime.cjs');
const E = require('../../dist/runtime/expression.js');
const { decode } = require('../../dist/runtime/dialogue-result.cjs');
const replyText = require('../../dist/runtime/reply-text.cjs');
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

test('desktop story round-trip keeps planner and dialogue aligned on active node, lore hits, inline mode and invalid selection', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-story-plan-'));
  const file = path.join(dir, 'profile.db');
  const companionRoot = path.join(dir, 'companion');
  const profile = { profileId: 'p', characterId: card.characterId, name: '小春' };
  const database = new ProfileDatabase(file);
  const store = new SessionStore(database, profile);
  store.update('default', { summary: '日常摘要' });

  const dailyMarkers = [
    '日常身份标记',
    '日常语气规则标记',
    '日常玩家关系标记',
    '日常世界观标记',
    '日常关系标记',
    '日常场景标记',
    '日常策略标记',
    '日常人设指令标记',
    '日常记录',
    '常驻人设',
    '日常摘要',
  ];
  const definitions = Object.fromEntries(
    Object.keys(E.profiles).map(key => [key, ['daily when ' + key, 'daily avoid', 'daily-trait']]),
  );
  const packData: Record<string, any> = {
    behavior: {
      mood: {
        definitions,
        style: 'daily style',
        policy: 'daily policy',
        planningPolicy: 'daily planning',
        humorPolicy: 'daily humor',
      },
    },
    relationship: {
      groups: [],
      branch: 'none',
      instruction: '日常关系标记',
      sceneInstruction: '日常场景标记',
      interactionInstruction: '日常策略标记',
    },
    profile: {
      identity: { summary: '日常身份标记' },
      styleRules: [{ id: 'daily-trait', text: '日常语气规则标记', sourceIds: ['daily-source'] }],
      playerRelationship: { instruction: '日常玩家关系标记' },
      worldview: [{ id: 'game', fact: '日常世界观标记' }],
    },
    persona: {
      roleInstruction: '日常人设指令标记',
      evidenceInstruction: '日常证据说明',
      responseInstruction: '日常回应说明',
    },
    dialogue: { lines: [] },
    appearanceRules: { defaults: { outfit: 'daily-coat' } },
    canonRules: { outfitScene: {}, gates: {}, sceneTerms: {} },
    facts: { facts: [] },
  };
  const pack = {
    manifest: { characterId: card.characterId, name: '小春', identity: { actor: 'daily actor' }, runtime: { adapter: 'layered-v1' } },
    read: (key: string) => packData[key],
  };
  const canon = createCanon({ pack });
  const mood = createMood({ pack, canon });
  const companion = new Companion({
    root: companionRoot,
    safe: { isEncryptionAvailable: () => false },
    mood,
    memorySession: () => store.active(),
  });

  const plannerRequests: any[] = [];
  const plan = {
    expressions: ['neutral'],
    intent: 'respond',
    interest: 'topic',
    engagement: 'normal',
    happiness: 0,
    desktopAction: 'none',
  };
  const server = http.createServer(async (req, res) => {
    res.setHeader('Connection', 'close');
    let raw = '';
    for await (const bytes of req) raw += bytes;
    const body = JSON.parse(raw);
    plannerRequests.push(body);
    const value = body.questions
      ? {
          answers: Object.fromEntries(
            Object.entries(body.questions).map(([id]) => [
              id,
              {
                type: 'choice',
                choice: { phases: 'single', start: 'neutral', intent: 'respond', interest: 'topic', engagement: 'normal', happiness: '0', desktopAction: 'none' }[id] || 'neutral',
                confidence: 0.9,
              },
            ]),
          ),
        }
      : { choices: [{ message: { content: JSON.stringify(plan) } }] };
    if (!res.destroyed) res.end(JSON.stringify(value));
  });
  await listenLoopback(server);
  const plannerConfig = {
    provider: 'chat',
    enabled: true,
    baseUrl: `http://127.0.0.1:${(server.address() as any).port}/v1`,
    model: 'local-plan',
    maxOutputTokens: 1024,
  };
  companion.change((d: any) => {
    d.routes.presentation = { ...plannerConfig };
  });

  t.after(async () => {
    companion.stop();
    await companion.drain();
    server.closeAllConnections();
    server.close();
    database.close();
    assert.equal(path.dirname(fs.realpathSync(dir)), fs.realpathSync(os.tmpdir()));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const dialogueRequests: any[] = [];
  const dialogueConfigs: any[] = [];
  let activeStory: any = story;
  const handlers = new Map();
  const role: any = {
    managedConfig: { connections: { chat: { timeoutMs: 60000 } } },
    currentStory: () => activeStory,
    get sessionStore() {
      return store;
    },
    characterPack: pack,
    platform: { now: Date.now, newId: () => crypto.randomUUID() },
    state: {
      settings: {},
      ai: { model: 'mock', baseUrl: 'https://example.test', persona: '常驻人设' },
      history: [{ role: 'user', content: '日常记录' }],
    },
    chatEpoch: 0,
    chatRevision: 0,
    chatController: null,
    chatSession: [],
    replyInteraction: { exclusive: () => false, clear() {} },
    Canon: { VERSION: 1 },
    Mood: { localPresentation: (reply: string, ctx: any) => mood.localPresentation(reply, ctx) },
    Presentation: { validate() {} },
    S: { sleeping: () => false },
    careEnabled: true,
    chatDelivery() {},
    broadcast() {},
    ensureChatSession() {},
    activeAppearance: () => null,
    ensureDesktopAppearance: () => null,
    sceneStats: () => ({ sceneLocation: 'home' }),
    writeJournal() {},
    journalContext() {},
    companion,
    smoke: true,
    AI: {
      endpoint() {},
      async replyTurn(input: any) {
        dialogueConfigs.push(input.config);
        return generateDialogue(
          { ...input, structured: true },
          {
            canon,
            persona: packData.persona,
            mood,
            now: Date.now,
            note() {},
            text: replyText,
            decode: (content: string, onFullText: (text: string) => void) => decode(content, { mood, onFullText }),
            request: async (body: any) => {
              dialogueRequests.push(body);
              const content = input.config.inlinePresentation
                ? JSON.stringify({
                    intent: 'respond',
                    happiness: 0,
                    desktopAction: 'none',
                    segments: [{ mood: 'neutral', action: -1, text: '收到' }],
                  })
                : '收到';
              return { choices: [{ message: { content }, finish_reason: 'stop' }] };
            },
          },
        );
      },
    },
  };

  registerChatCommands({
    handle: (name: string, handler: any) => handlers.set(name, handler),
    store: () => store,
    currentStory: role.currentStory,
    cancelPending() {
      role.chatEpoch++;
      role.chatController?.abort();
    },
    advanceRevision: () => ++role.chatRevision,
    broadcast() {},
  });
  const jump = (key: string | null) => handlers.get('session:story')({}, { id: 'default', key });
  const choose = (node: string) => jump(story.choices.find((item: any) => item.id === node).key);
  const send = async (value: string) => {
    const response = await sendChat(role, value, { textOnly: true }, new AbortController().signal);
    assert.ok(response.ok, response.error);
    return response;
  };
  const assertNoDailyMarkers = (text: string, label: string) => {
    for (const marker of dailyMarkers) {
      assert.ok(!text.includes(marker), `${label} leaked daily marker: ${marker}`);
    }
  };
  const assertNoPolicyField = (plannerBody: any) => {
    const userContext = JSON.parse(plannerBody.messages[1].content);
    assert.equal(Object.hasOwn(userContext, '_policy'), false);
    assert.doesNotMatch(plannerBody.messages[1].content, /"_policy"/);
  };

  // 1. meet -> dating (inherits '恋人' from 'together', knows '旧书店') -> meet (both disappear)
  choose('meet');
  await send('你好');
  assert.equal(plannerRequests.length, 1);
  assert.equal(dialogueRequests.length, 1);
  assert.equal(dialogueConfigs.at(-1).inlinePresentation, false);
  const meetPlan1 = JSON.stringify(plannerRequests.at(-1));
  const meetBody1 = JSON.stringify(dialogueRequests.at(-1).messages);
  assert.match(meetPlan1, /刚认识的同学/);
  assert.match(meetBody1, /刚认识的同学/);
  assert.doesNotMatch(meetPlan1, /恋人|旧书店/);
  assert.doesNotMatch(meetBody1, /恋人|旧书店/);
  assertNoDailyMarkers(meetPlan1, 'meet1 planner');
  assertNoDailyMarkers(meetBody1, 'meet1 dialogue');
  assertNoPolicyField(plannerRequests.at(-1));

  choose('dating');
  await send('约会去哪里');
  assert.equal(plannerRequests.length, 2);
  assert.equal(dialogueRequests.length, 2);
  const datingPlan = JSON.stringify(plannerRequests.at(-1));
  const datingBody = JSON.stringify(dialogueRequests.at(-1).messages);
  assert.match(datingPlan, /恋人/);
  assert.match(datingPlan, /旧书店/);
  assert.match(datingBody, /恋人/);
  assert.match(datingBody, /旧书店/);
  assertNoDailyMarkers(datingPlan, 'dating planner');
  assertNoDailyMarkers(datingBody, 'dating dialogue');
  assertNoPolicyField(plannerRequests.at(-1));

  choose('meet');
  await send('你好');
  assert.equal(plannerRequests.length, 3);
  assert.equal(dialogueRequests.length, 3);
  const meetPlan2 = JSON.stringify(plannerRequests.at(-1));
  const meetBody2 = JSON.stringify(dialogueRequests.at(-1).messages);
  assert.match(meetPlan2, /刚认识的同学/);
  assert.match(meetBody2, /刚认识的同学/);
  assert.doesNotMatch(meetPlan2, /恋人|旧书店/);
  assert.doesNotMatch(meetBody2, /恋人|旧书店/);
  assertNoDailyMarkers(meetPlan2, 'meet2 planner');
  assertNoDailyMarkers(meetBody2, 'meet2 dialogue');
  assertNoPolicyField(plannerRequests.at(-1));

  // 2. rain node: '你好' (miss) -> '礼物' (hit); check lore-only '内侧绣着'
  choose('rain');
  await send('你好');
  assert.equal(plannerRequests.length, 4);
  assert.equal(dialogueRequests.length, 4);
  const rainMissPlan = JSON.stringify(plannerRequests.at(-1));
  const rainMissBody = JSON.stringify(dialogueRequests.at(-1).messages);
  assert.doesNotMatch(rainMissPlan, /内侧绣着/);
  assert.doesNotMatch(rainMissBody, /内侧绣着/);
  assertNoDailyMarkers(rainMissPlan, 'rain miss planner');
  assertNoPolicyField(plannerRequests.at(-1));

  await send('礼物');
  assert.equal(plannerRequests.length, 5);
  assert.equal(dialogueRequests.length, 5);
  const rainHitPlan = JSON.stringify(plannerRequests.at(-1));
  const rainHitBody = JSON.stringify(dialogueRequests.at(-1).messages);
  assert.match(rainHitPlan, /内侧绣着/);
  assert.match(rainHitBody, /内侧绣着/);
  assertNoDailyMarkers(rainHitPlan, 'rain hit planner');
  assertNoPolicyField(plannerRequests.at(-1));

  // 3. inlinePresentation === true with presentation route disabled: 0 planner requests, dialogue receives inlinePresentation === true
  companion.change((d: any) => {
    d.routes.presentation.enabled = false;
  });
  role.state.ai.inlinePresentation = true;
  const planCountBeforeInline = plannerRequests.length;
  const dialogueCountBeforeInline = dialogueRequests.length;
  const inlineRes = await send('你好');
  assert.equal(inlineRes.text, '收到');
  assert.equal(plannerRequests.length, planCountBeforeInline);
  assert.equal(dialogueRequests.length, dialogueCountBeforeInline + 1);
  assert.equal(dialogueConfigs.at(-1).inlinePresentation, true);

  // Also check JEV state.context strips _policy and state.rules excludes daily priority
  const jevResult = await companion.moodRoutes.planMood(
    { ...plannerConfig, provider: 'jev' },
    '',
    mood.context({ text: '你好', config: { storyContext: story.resolve('meet').context } }),
  );
  assert.deepEqual(jevResult, plan);
  const jevRequest = plannerRequests.at(-1);
  assert.equal(Object.hasOwn(jevRequest.state.context, '_policy'), false);
  assert.doesNotMatch(JSON.stringify(jevRequest.state.context), /"_policy"/);
  assertNoDailyMarkers(JSON.stringify(jevRequest.state), 'jev story state');

  // 4. Invalid selected story node when sending: returns error and neither request count increases
  const planCountBeforeInvalid = plannerRequests.length;
  const dialogueCountBeforeInvalid = dialogueRequests.length;
  activeStory = null;
  const invalidRes = await sendChat(role, '还在吗', { textOnly: true }, new AbortController().signal);
  assert.equal(invalidRes.ok, undefined);
  assert.equal(invalidRes.error, '当前剧情节点不可用，请重新选择原作时间线或日常陪伴。');
  assert.equal(plannerRequests.length, planCountBeforeInvalid);
  assert.equal(dialogueRequests.length, dialogueCountBeforeInvalid);
});
