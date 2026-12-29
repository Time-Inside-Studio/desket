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

test('desktop city lookup is opt-in and a weather outage preserves the manually entered city', async () => {
  const { createRealitySource } = require('../../dist/runtime/role-reality.cjs');
  let requests = 0;
  const source = createRealitySource(() => 1000, async () => {
    requests++;
    throw Error('offline');
  });
  const signal = new AbortController().signal;
  const options = { city: '虚构港', location: false, weather: true };
  assert.equal((await source.snapshot(options, signal)).city, undefined);
  assert.equal(requests, 0);
  options.location = true;
  const snapshot = await source.snapshot(options, signal);
  assert.equal(snapshot.city, options.city);
  assert.equal(snapshot.weather, undefined);
  await source.snapshot(options, signal);
  assert.equal(requests, 1);
  source.clear();
  await source.snapshot(options, signal);
  assert.equal(requests, 2);
});

test('desktop daily context reaches only the reply, respects care opt-in and skips story sessions', async () => {
  const { createRealitySource } = require('../../dist/runtime/role-reality.cjs');
  const { backgroundReply } = require('../../dist/runtime/plugins/dialogue-transaction.cjs');
  const received = [];
  const { role, stored, requests } = fixture(async request => {
    received.push(request.config);
    return '你好';
  });
  const reality = { enabled: true, city: '虚构港', location: true, weather: true, care: false };
  const proactiveConfig = { reality, channel: 'desktop' };
  Object.assign(role.companion, { store: { data: { proactiveConfig, events: [] } } });
  const urls = [];
  const source = createRealitySource(role.platform.now, async url => {
    urls.push(url);
    return Response.json(url.pathname.includes('search') ? { results: [{ latitude: 31.238, longitude: 118.872 }] }
      : { current: { temperature_2m: 12, weather_code: 61, time: 1 } });
  });
  Object.assign(role, { reality: source, roleDialogue: { enabled: true } });
  Object.assign(role.AI, { reply: async request => request.config.realityContext });
  assert.equal((await sendChat(role, '你好')).ok, true);
  assert.equal(received[0].realityContext.city, reality.city);
  assert.equal(received[0].realityContext.weather, undefined);
  assert.equal(urls.length, 0);
  const report = await received[0].realityTools.get_weather();
  assert.equal(JSON.parse(report[0]).摄氏度, 12);
  assert.equal(urls[1].searchParams.get('latitude'), '31.2');
  assert.equal(urls[1].searchParams.get('longitude'), '118.9');
  assert.doesNotMatch(JSON.stringify([received, stored, requests]), /31.238|118.872/);
  assert.doesNotMatch(JSON.stringify([stored, requests]), /虚构港/);
  const care = () => backgroundReply(role, '关心', undefined, { proactive: true });
  assert.equal(await care(), undefined);
  reality.care = true;
  assert.equal((await care()).weather.temperatureC, 12);
  assert.equal(urls.length, 2);
  proactiveConfig.channel = 'qq';
  assert.equal(await care(), undefined);
  proactiveConfig.channel = 'desktop';
  Object.assign(role.sessionStore.active(), { storyKey: 'story' });
  assert.equal(await care(), undefined);
});

function planned(beats, continuation = 'await-user') {
  const harness = fixture(null);
  const { spoken } = harness;
  const { ReplyInteractionGuard } = require('../../dist/runtime/reply-interaction.cjs');
  const memories = [], finished = [], moods = [];
  const role = Object.assign(harness.role, {replyInteraction:new ReplyInteractionGuard(), chatPlayback:{done:null, controller:null}});
  Object.assign(role, {
    reservePocketTurn: async () => rows => finished.push(rows?.map(row => row.text)),
    notify: text => { throw Error(text); },
    speak(message, delivery) {
      spoken.push({ message, delivery });
      role.replyInteraction.begin(delivery, message);
      return { status: 'awaiting-receipt', id: message.id };
    },
  });
  Object.assign(role.companion, {
    generateTurn: async () => ({
      text: beats.map(beat => beat.text || '').join(''),
      plan: { intent: 'respond' }, dialoguePlan: { version: 1, continuation, beats },
      presentation: [{ start: 0, end: 2, emotion: 'neutral' }, { start: 2, end: 3, emotion: 'happy' }],
    }),
    commitMood: plan => moods.push(plan),
    afterChat: (_, assistant) => memories.push(assistant.text),
  });
  return { ...harness, role, memories, finished, moods };
}

const pair = [{ kind: 'message', text: '甲' }, { kind: 'message', text: '乙丙', pauseMs: 1 }];

test('one turn waits for each playback owner, slices faces and commits memory and sync once', async () => {
  const { role, stored, spoken, memories, finished, moods } = planned(pair);
  assert.equal((await sendChat(role, '问')).ok, true);
  assert.equal(spoken.length, 1);
  const first = spoken[0].message;
  assert.equal(role.replyInteraction.finish('other', first.id), false);
  assert.equal(stored.length, 1);
  assert.equal(role.replyInteraction.finish('desktop', first.id), true);
  await role.chatPlayback.done;
  assert.deepEqual(stored.flatMap(batch => batch.rows.map(row => [row.text,row.sequence,row.turnId])),
    [['问',0,first.turnId],['甲',1,first.turnId],['乙丙',2,first.turnId]]);
  assert.deepEqual(spoken[1].message.presentation.map(({ start,end }) => [start,end]), [[0,1],[1,2]]);
  assert.deepEqual(memories, ['甲\n乙丙']);
  assert.deepEqual(moods, [{ intent: 'respond' }]);
  assert.deepEqual(finished, [['问','甲','乙丙']]);
});

test('a new message interrupts only the pending suffix and remembers the visible prefix', async () => {
  const { role, stored, memories, finished } = planned(pair);
  await sendChat(role, '问');
  role.companion.generateTurn = async () => ({ text: '新回复', plan: { intent: 'respond' }, presentation: [] });
  assert.equal((await sendChat(role, '再问')).ok, true);
  assert.deepEqual(stored.flatMap(batch => batch.rows.map(row => row.text)), ['问','甲','再问','新回复']);
  assert.deepEqual(memories, ['甲','新回复']);
  assert.deepEqual(finished, [['问','甲'],['再问','新回复']]);
});

test('packet line breaks and copied action tags preserve movement, message boundaries and expression offsets', async () => {
  const { role, spoken } = planned([{ ...pair[0], text: '甲[a:0]', sceneAction: 'approach' }, pair[1]]);
  const generate = role.companion.generateTurn;
  role.companion.generateTurn = async (options, run) => ({
    ...await generate(options, run), text: '甲\n乙丙', sceneMark: '窗边',
    presentation: [{ start: 0, end: 2, emotion: 'neutral' }, { start: 2, end: 4, emotion: 'happy' }],
  });
  const sceneWindow = { isDestroyed: () => false };
  Object.assign(role, { sceneWindow });
  const scene = { key: 'room', marks: ['窗边'], actions: ['approach'] };
  await sendChat(role, '问', { sceneWindow, scene });
  const first = spoken[0].message;
  assert.equal(first.spokenText, '甲');
  assert.equal(first.sceneMark.name, '窗边');
  assert.equal(first.sceneAction, 'approach');
  role.replyInteraction.finish(spoken[0].delivery, first.id);
  await role.chatPlayback.done;
  assert.equal(spoken[1].message.spokenText, '乙丙');
  assert.deepEqual(spoken[1].message.presentation, [{ start: 0, end: 2, emotion: 'happy' }]);
});

test('scene movement and a silent kiss stay attached to a real line, invalid plans fall back intact', async () => {
  const { role, spoken, stored } = planned([{kind:'action',sceneMark:'窗边'}, {kind:'message',text:'过来'}, {kind:'action',sceneAction:'kiss'}]);
  const sceneWindow = { isDestroyed: () => false };
  Object.assign(role, {sceneWindow});
  const scene = {key:'room',marks:['窗边'],actions:['kiss']};
  await sendChat(role, '问', { sceneWindow, scene });
  assert.deepEqual(spoken[0].message.delivery.before.map(row=>row.sceneMark), ['窗边']);
  assert.deepEqual(spoken[0].message.delivery.after.map(row=>row.sceneAction), ['kiss']);
  assert.equal(stored[0].rows.length,2);
  await sendChat(role, '问', { sceneWindow, scene:{...scene, actions:[]} });
  assert.equal(spoken[1].message.delivery, undefined);
  assert.equal(spoken[1].message.text,'过来');
});

test('text-only and bot chat use the same boundaries without desktop playback', async () => {
  const {role, spoken, stored} = planned(pair);
  await sendChat(role, '问', {textOnly:true});
  await role.chatPlayback.done;
  assert.deepEqual(stored.flatMap(batch=>batch.rows.map(row=>row.text)), ['问','甲','乙丙']);
  Object.assign(role,{QQMedia:{prepareMessage:async ({text})=>({text,images:[],notice:''})}});
  const result=await sendChat(role,'问',{channel:'qq'});
  assert.deepEqual(result.replies,['甲','乙丙']);
  assert.deepEqual(spoken,[]);
});

test('Bot group turns save a transcript without reading personal history or memories', async () => {
  const { role, stored } = fixture(async request => {
    assert.deepEqual(request.history, []);
    assert.deepEqual(request.config.memories, []);
    assert.equal(request.config.sessionSummary, '');
    return '群聊回复';
  });
  const group = { id: 'group', memoryPolicy: 'timeline', summary: 'private' };
  role.state.history = [{ role: 'user', content: 'private' }];
  Object.assign(role.sessionStore, {
    list: () => ({ sessions: [role.sessionStore.active(), group] }),
    historyForContext: () => assert.fail('private history requested'),
  });
  role.companion.prepareMemories = () => assert.fail('private memories requested');
  Object.assign(role, { QQMedia: { prepareMessage: async ({ text }) => ({ text, images: [], notice: '' }) } });
  const result = await sendChat(role, '群聊', { channel: 'qq', externalShared: true, sessionId: group.id });
  assert.equal(result.ok, true);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].id, group.id);
  assert.deepEqual(stored[0].options.contextTexts, [null, null]);
  assert.deepEqual(role.chatSession, []);
  assert.equal(role.state.history[0].content, 'private');
});

test('Bot chat writes to the manually selected session while the chat window stays on another session', async () => {
  const harness = fixture(async request => {
    assert.equal(request.config.sessionSummary,'Bot summary');
    assert.equal(request.history[0].content,'session-2');
    return '收到';
  });
  const selected = { id: 'session-2', memoryPolicy: 'timeline', timelineOrder: 3, summary: 'Bot summary' };
  Object.assign(harness.role.sessionStore, {
    list: () => ({ sessions: [harness.role.sessionStore.active(), selected] }),
    historyForContext: id => [{role:'user', content:id}],
  });
  Object.assign(harness.role, {
    QQMedia: { prepareMessage: async ({ text }) => ({ text, images: [], notice: '' }) },
  });
  const result = await sendChat(harness.role, '来自 Bot', { channel: 'qq', sessionId: selected.id });
  assert.equal(result.ok, true);
  assert.equal(harness.stored[0].id, selected.id);
  assert.deepEqual(harness.role.chatSession, []);
  assert.deepEqual(harness.role.state.history, []);
  assert.ok(harness.pending.every(value => !value));
  assert.deepEqual(harness.stored[0].rows.map(row => [row.role, row.text]), [['user', '来自 Bot'], ['assistant', '收到']]);
});

test('proactive generation reads the pinned session history, summary and memory policy', async () => {
  const { backgroundReply } = require('../../dist/runtime/plugins/dialogue-transaction.cjs');
  const { role } = fixture(async () => '');
  const target = { id: 'session-2', summary: '目标会话摘要', memoryPolicy: 'timeline' };
  Object.assign(role, { roleDialogue: { enabled: true } });
  Object.assign(role.sessionStore, {
    list: () => ({ sessions: [role.sessionStore.active(), target] }),
    historyForContext: id => [{ role: 'user', content: id }],
  });
  Object.assign(role.companion, { prepareMemories: async (_query, _signal, session) => [session.id] });
  Object.assign(role.AI, { reply: async request => request });
  const generate = () => backgroundReply(role, '关心', undefined, { proactive: true, sessionId: target.id });
  const request = await generate();
  assert.equal(request.config.sessionSummary, target.summary);
  assert.deepEqual(request.history.map(row => row.content), [target.id]);
  assert.deepEqual(request.config.memories, [target.id]);
  target.memoryPolicy = 'isolated';
  assert.deepEqual((await generate()).config.memories, []);
});

test('a check-in is armed only after the last visible message, and can be disabled separately', async () => {
  const {createProactiveRuntime} = require('../../dist/runtime/plugins/proactive-runtime.cjs');
  for (const enabled of [true, false]) {
    const {role, spoken} = planned(pair, 'check-in-1h');
    const service = createProactiveRuntime({clock: role.platform.now});
    const data = {proactiveConfig: {messagingEnabled: true, checkInEnabled: enabled, channel: 'desktop'}, proactive: {}};
    Object.assign(role.companion, {
      store: {data}, change: fn => fn(data), proactiveSessionId: () => 'session-1', proactiveService: () => service,
    });
    await sendChat(role, '问');
    assert.equal(data.proactive['pendingReply'], undefined);
    role.replyInteraction.finish('desktop', spoken[0].message.id);
    if (enabled) {
      await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(spoken.length, 2);
      assert.equal(data.proactive['pendingReply'], undefined);
      role.replyInteraction.finish('desktop', spoken[1].message.id);
    }
    await role.chatPlayback.done;
    assert.equal(data.proactive['pendingReply']?.due, enabled ? role.platform.now() + 3600000 : undefined);
  }
});

test('follow-up uses recent history once, respects skip and is cancelled on a new turn', async () => {
  const {createProactiveRuntime}=require('../../dist/runtime/plugins/proactive-runtime.cjs');
  for (const answer of ['新的补充', '[SKIP]', '打断', '免打扰', '达到上限', '关闭总开关', '固定其他会话', '关闭补充']) {
    const {role, stored, finished} = planned([pair[0]], 'continue');
    const calls=[];
    Object.assign(role,{roleDialogue:{enabled:true}, waitForFollowup:async signal=>!signal.aborted});
    const service=createProactiveRuntime({clock:role.platform.now});
    const data={proactiveConfig:{enabled:answer==='关闭总开关',messagingEnabled:answer!=='关闭总开关',followupEnabled:answer!=='关闭补充',careEnabled:false,channel:'desktop',quietStart:answer==='免打扰'?8:23,quietEnd:8,
      minHours:2,maxHours:6,maxUnanswered:2,maxOutputTokens:300},proactive:{lastChat:1000,unanswered:0,
      day:require('../../dist/runtime/core-important-events.cjs').day(1000),attempts:answer==='达到上限'?3:0}};
    Object.assign(role.companion,{
      activeSessionId:()=>answer==='固定其他会话'?'session-2':'session-1',
      store:{data},jobs:new Map(),pendingJobs:new Set(),change:fn=>fn(data),cancel(){},
      proactiveModelReady:()=>true,proactiveGenerate:()=>'',proactiveService:()=>service,
      job:(_kind,run)=>run(new AbortController().signal),
    });
    Object.assign(role.AI,{reply:async request=>{calls.push(request);return answer;}});
    await sendChat(role,'问',{textOnly:true});
    if (answer==='打断') role.chatPlayback.controller.abort();
    await role.chatPlayback.done;
    assert.equal(calls.length,['新的补充','[SKIP]'].includes(answer)?1:0);
    if (calls.length) assert.deepEqual(calls[0].history.map(row=>row.content),['问','甲']);
    assert.equal(stored.length,answer==='新的补充'?2:1);
    if (stored.length===2) {
      assert.equal(stored[1].rows[0].origin,'follow-up');
      assert.deepEqual(finished,[['问','甲'],['新的补充']]);
    }
  }
});

test('a failed later write stops delivery and only commits the successful prefix', async () => {
  const {role, spoken, memories, finished} = planned(pair);
  const errors=[];
  Object.assign(role,{notify:message=>errors.push(message)});
  await sendChat(role,'问');
  role.sessionStore.append=()=>{throw Error('storage-full');};
  role.replyInteraction.finish('desktop',spoken[0].message.id);
  await role.chatPlayback.done;
  assert.equal(errors.length,1);
  assert.deepEqual(memories,['甲']);
  assert.deepEqual(finished,[['问','甲']]);
  assert.equal(spoken.length,1);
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

test('isolated sendChat skips lookup, injection and capture even for pinned memories', async () => {
  const { role, requests } = fixture(async () => '你好');
  role.sessionStore.active().memoryPolicy = 'isolated';
  role.companion.memories = () => [{ text: '其他会话', pinned: true }];
  let calls = 0;
  role.companion.prepareMemories = async () => { calls++; return []; };
  role.companion.afterChat = () => { calls++; };
  assert.equal((await sendChat(role, '你好')).ok, true);
  assert.equal(calls, 0);
  assert.deepEqual(requests[0].config.memories, []);
});

test('memory commands commit after transcript persistence with local-only context', async () => {
  const { role, stored, requests } = fixture(() => assert.fail('unexpected model request'));
  let saved = 0;
  Object.assign(role.companion, { localMemory: () => ({ message: '已记住', commit() { saved++; } }) });
  const reply = await sendChat(role, '记住：我喜欢红茶');
  assert.equal(reply.localOnly, true);
  assert.equal(saved, 1);
  assert.equal(requests.length, 0);
  assert.deepEqual(stored[0].options.contextTexts, [null, null]);
  role.sessionStore.append = () => { throw Error('disk'); };
  const failure = await sendChat(role, '记住：我喜欢绿茶');
  assert.match(failure.error, /写入失败/);
  assert.equal(saved, 1);
});

test('IM persists each send, coalesces fast corrections and discards stale generation', async () => {
  const prompts = [];
  let started, release;
  const blocked = new Promise(resolve => { release = resolve; });
  const firstRequest = new Promise(resolve => { started = resolve; });
  const { role, stored } = fixture(async request => {
    prompts.push(request);
    if (prompts.length === 1) { started(); await blocked; return '旧回复'; }
    return '周六见';
  });
  const send = value => sendChat(role, value, {textOnly:true, im:true});
  const first = send('在吗');
  const second = send('周五出发');
  assert.deepEqual(stored.flatMap(batch => batch.rows.map(row => row.text)), ['在吗','周五出发']);
  await firstRequest;
  const third = send('改成周六');
  release();
  await Promise.all([first,second,third]);
  const texts = ['在吗','周五出发','改成周六','周六见'];
  assert.deepEqual(stored.flatMap(batch => batch.rows.map(row => row.text)),texts);
  assert.deepEqual(role.chatSession.map(row=>row.text),texts);
  assert.equal(prompts.length,2);
  assert.deepEqual(prompts[1].history.map(row => row.content),texts.slice(0,2));
});

test('IM interjections discard even an undelivered staged suffix and retry the last failed message only',async()=>{
  const {role,stored} = planned([pair[0], {...pair[1],pauseMs:5000,interruptible:false}]);
  const send=value=>sendChat(role,value,{im:true,textOnly:true});
  await send('问');
  role.companion.generateTurn=async()=>{throw Error('离线')};
  const failure=await send('再问');
  assert.ok(failure.error && failure.accepted);
  const last=role.chatSession.at(-1);
  assert.deepEqual(role.chatSession.map(row=>row.text),['问','甲','再问']);
  role.companion.generateTurn=async()=>({text:'好',plan:{intent:'respond'},presentation:[]});
  assert.equal((await send({retryId:last.id})).ok,true);
  assert.ok((await send({retryId:last.id})).error);
  assert.deepEqual(stored.flatMap(batch=>batch.rows.map(row=>row.text)),['问','甲','再问','好']);
});


test('IM keeps only undelivered dialogue as one-use context across rapid corrections', async () => {
  const { role, stored } = planned([pair[0], {...pair[1], pauseMs:5000}]);
  const send = value => sendChat(role, value, {im:true,textOnly:true});
  Object.assign(role, {replySpeed:'fast'});
  await send('问');
  const prompts = [];
  role.companion.generateTurn = fixture(null).role.companion.generateTurn;
  role.AI.replyTurn = async request => { prompts.push(request.config.unsentReply); return '收到'; };
  await Promise.all([send('等等'), send('明天')]);
  await send('好');
  assert.deepEqual(prompts, [['乙丙'], undefined]);
  assert.deepEqual(stored.flatMap(batch=>batch.rows.map(row=>row.text)), ['问','甲','等等','明天','收到','好','收到']);
});


test('slow IM permits a correction before the first bubble without exposing streamed drafts', async () => {
  const ready = Promise.withResolvers<void>();
  const drafts = [];
  const {role, pending, stored} = fixture(async request => {
    drafts.push(request.config.unsentReply);
    if (drafts.length === 1) {
      request.onDelta('原计划');
      ready.resolve();
      return '原计划';
    }
    return '改好了';
  });
  const send = text => sendChat(role,text,{im:true,textOnly:true});
  Object.assign(role,{replySpeed:'slow'});
  const first = send('周五');
  await ready.promise;
  await new Promise(resolve=>setTimeout(resolve, 10));
  assert.equal(pending.some(row=>row?.draft),false);
  Object.assign(role,{replySpeed:'fast'});
  await Promise.all([first, send('改周六')]);
  assert.deepEqual(drafts,[undefined,['原计划']]);
  assert.deepEqual(stored.flatMap(batch=>batch.rows.map(row=>row.text)),['周五','改周六','改好了']);
});

test('interrupting a streaming reply retains decoded dialogue only for the next request', async () => {
  const ready = Promise.withResolvers<void>();
  const drafts = [];
  const {role, stored} = fixture(async request => {
    drafts.push(request.config.unsentReply);
    if (drafts.length === 1) {
      request.onDraftText('还记得那次');
      ready.resolve();
      await new Promise(resolve => request.signal.addEventListener('abort', resolve, {once:true}));
      request.onDraftText('过期内容');
    }
    return '好';
  });
  Object.assign(role, {replySpeed:'fast'});
  const send = value => sendChat(role, value, {im:true, textOnly:true});
  const first = send('早');
  await ready.promise;
  await Promise.all([first, send('等一下')]);
  await send('继续');
  assert.deepEqual(drafts,[undefined,['还记得那次'],undefined]);
  assert.doesNotMatch(JSON.stringify(stored), /还记得那次|过期内容/);
});

function localMemoryHarness(replyTurn: (request: any) => Promise<string> = async () => '正常回复') {
  const { Companion } = require('../../dist/runtime/companion-runtime.cjs');
  const { defaults } = require('../../dist/runtime/companion-store.cjs');
  const counts = { prepareMemories: 0, generateTurn: 0, replyTurn: 0, afterChat: 0 };
  const requests = [];
  const appends = [];
  const harness = fixture(async request => {
    counts.replyTurn++;
    requests.push(request);
    return replyTurn(request);
  });
  const { role: baseRole } = harness;
  const role: any = baseRole;
  const store = {
    data: defaults(),
    revision: 0,
    error: null,
    change(fn: (data: any) => void) {
      fn(this.data);
      this.revision++;
    },
  };
  const baseGenerateTurn = role.companion.generateTurn;
  Object.assign(role.companion, {
    store,
    change(fn: (data: any) => void) { this.store.change(fn); },
    cancel() {},
    memoryEngine: null,
    memoryService: () => ({ retrieve: () => [] }),
    localMemory: Companion.prototype.localMemory,
    prepareMemories: async () => { counts.prepareMemories++; return []; },
    generateTurn: async (input: any, generate: any) => {
      counts.generateTurn++;
      return baseGenerateTurn(input, generate);
    },
    afterChat: () => { counts.afterChat++; },
  });
  role.replySpeed = 'fast';
  role.sceneWindow = { isDestroyed: () => false };
  const session = { id: 'session-1', memoryPolicy: 'timeline', timelineOrder: 2, summary: '' };
  role.sessionStore = {
    active: () => session,
    append(id: any, rows: any[], options: any) {
      return appends.push({
        id,
        rows: rows.map((row: any) => ({ ...row })),
        contextTexts: options?.contextTexts?.slice(),
      });
    },
    historyForContext(id: any, limit = 12) {
      const history = [];
      for (const entry of appends) {
        if (entry.id !== id) continue;
        entry.rows.forEach((row, index) => {
          const text = entry.contextTexts ? entry.contextTexts[index] : row.text;
          if (text != null && !row.localMemory) history.push({ role: row.role, content: text });
        });
      }
      return limit > 0 ? history.slice(-limit) : history;
    },
  };
  return { role, store, counts, appends, requests, session, spoken: harness.spoken };
}

function assertLocalMemoryCommand(appends, startAppend, counts, result, role, session, excludedTexts) {
  assert.equal(result.accepted, true);
  assert.equal(result.ok, true);
  assert.equal(result.localOnly, true);
  assert.deepEqual(counts, { prepareMemories: 0, generateTurn: 0, replyTurn: 0, afterChat: 0 });
  const batch = appends.slice(startAppend);
  assert.equal(batch.length, 2);
  assert.equal(batch[0].rows.length, 1);
  assert.equal(batch[0].rows[0].role, 'user');
  assert.equal(batch[0].rows[0].localMemory, true);
  assert.deepEqual(batch[0].contextTexts, [null]);
  assert.equal(batch[1].rows.length, 1);
  assert.equal(batch[1].rows[0].role, 'assistant');
  assert.equal(batch[1].rows[0].localMemory, true);
  assert.deepEqual(batch[1].contextTexts, [null]);
  const serializedHistory = JSON.stringify([role.state.history, role.sessionStore.historyForContext(session.id)]);
  for (const text of excludedTexts) assert.doesNotMatch(serializedHistory, new RegExp(text));
}

test('scene window and ordinary IM share local memory commands without calling model hooks', async () => {
  const { role, store, counts, appends, session } = localMemoryHarness();
  const sceneOptions = { im: true, sceneWindow: role.sceneWindow, scene: { key: 'room', scene: 'room' } };

  let start = appends.length;
  const remembered = await sendChat(role, '记住：我喜欢蓝色。', { im: true, textOnly: true });
  assert.equal(store.data.memories.length, 1);
  assert.equal(store.revision, 1);
  assertLocalMemoryCommand(appends, start, counts, remembered, role, session, ['记住：我喜欢蓝色', '已经记在手记里了']);

  start = appends.length;
  const forgotten = await sendChat(role, '忘记：我喜欢蓝色。', sceneOptions);
  assert.equal(store.data.memories.length, 0);
  assert.equal(store.revision, 2);
  assertLocalMemoryCommand(appends, start, counts, forgotten, role, session, ['忘记：我喜欢蓝色', '已经从手记中忘记这件事了']);
});

test('scene window local memory roundtrip mutates once and keeps normal scene history clean', async () => {
  const { role, store, counts, appends, requests, session } = localMemoryHarness();
  const sceneOptions = { im: true, sceneWindow: role.sceneWindow, scene: { key: 'room', scene: 'room' } };

  let start = appends.length;
  const remembered = await sendChat(role, '记住：我喜欢蓝色。', sceneOptions);
  assert.equal(store.data.memories.length, 1);
  assert.equal(store.revision, 1);
  assertLocalMemoryCommand(appends, start, counts, remembered, role, session, ['记住：我喜欢蓝色', '已经记在手记里了']);

  start = appends.length;
  const recalled = await sendChat(role, '你还记得我喜欢什么吗？', sceneOptions);
  assert.match(recalled.text, /我喜欢蓝色/);
  assert.equal(store.data.memories.length, 1);
  assert.equal(store.revision, 1);
  assertLocalMemoryCommand(appends, start, counts, recalled, role, session, ['你还记得我喜欢什么吗', '我喜欢蓝色']);

  start = appends.length;
  const forgotten = await sendChat(role, '忘记：我喜欢蓝色。', sceneOptions);
  assert.equal(store.data.memories.length, 0);
  assert.equal(store.revision, 2);
  assertLocalMemoryCommand(appends, start, counts, forgotten, role, session, ['忘记：我喜欢蓝色', '已经从手记中忘记这件事了']);

  const normal = await sendChat(role, '你好', sceneOptions);
  assert.equal(normal.ok, true);
  assert.equal(counts.replyTurn, 1);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].usageFeature, 'scene');
  assert.deepEqual(requests[0].history, []);
  assert.deepEqual(
    role.sessionStore.historyForContext(session.id).map(row => row.content),
    ['你好', '正常回复'],
  );
});

test('scene window structured action input is not treated as a local memory command', async () => {
  const { role, store, counts, appends, requests } = localMemoryHarness();
  const sceneOptions = { im: true, sceneWindow: role.sceneWindow, scene: { key: 'room', scene: 'room' } };
  const result = await sendChat(role, { dialogue: '记住：我喜欢蓝色。', action: '点头' }, sceneOptions);
  assert.equal(result.accepted, true);
  assert.equal(result.ok, true);
  assert.equal(result.localOnly, false);
  assert.equal(store.data.memories.length, 0);
  assert.equal(counts.replyTurn, 1);
  assert.equal(requests[0].usageFeature, 'scene');
  assert.equal(appends[0].rows[0].localMemory, undefined);
  assert.equal(appends[1].rows[0].localMemory, undefined);
});

test('scene window local memory receipt write failure aborts commit without calling model hooks', async () => {
  const { role, store, counts, appends } = localMemoryHarness();
  const sceneOptions = { im: true, sceneWindow: role.sceneWindow, scene: { key: 'room', scene: 'room' } };
  const baseAppend = role.sessionStore.append.bind(role.sessionStore);
  let calls = 0;
  role.sessionStore.append = (id, rows, options) => {
    calls++;
    if (calls === 2) throw Error('disk');
    return baseAppend(id, rows, options);
  };
  const result = await sendChat(role, '记住：我喜欢绿色。', sceneOptions);
  assert.equal(result.accepted, true);
  assert.match(result.error, /写入失败/);
  assert.equal(appends.length, 1);
  assert.equal(appends[0].rows[0].role, 'user');
  assert.equal(appends[0].rows[0].localMemory, true);
  assert.deepEqual(appends[0].contextTexts, [null]);
  assert.equal(store.data.memories.length, 0);
  assert.equal(store.revision, 0);
  assert.deepEqual(counts, { prepareMemories: 0, generateTurn: 0, replyTurn: 0, afterChat: 0 });
});

function assertInvalidatedLocalMemory({ result, counts, spoken, appends, startAppend, role, store, finishCalls, expectedUserText }) {
  assert.equal(result.accepted, true);
  assert.equal(result.error, '未执行本地记忆操作，请检查记忆服务和会话设置');
  assert.ok(!result.ok);
  assert.deepEqual(counts, { prepareMemories: 0, generateTurn: 0, replyTurn: 0, afterChat: 0 });
  assert.equal(spoken.length, 0);
  const newAppends = appends.slice(startAppend);
  assert.equal(newAppends.length, 1);
  assert.equal(newAppends[0].rows.length, 1);
  assert.equal(newAppends[0].rows[0].role, 'user');
  assert.equal(newAppends[0].rows[0].text, expectedUserText);
  assert.equal(newAppends[0].rows[0].localMemory, true);
  assert.deepEqual(newAppends[0].contextTexts, [null]);
  const lastRow = role.chatSession.at(-1);
  assert.equal(lastRow.role, 'user');
  assert.equal(lastRow.text, expectedUserText);
  assert.equal(lastRow.localMemory, true);
  assert.equal(store.data.memories.length, 1);
  assert.equal(finishCalls.length, 1);
  assert.equal(finishCalls[0], undefined);
  assert.equal(role.chatPending, null);
  assert.equal(role.chatController, null);
  assert.equal(role.chatPlayback.submission, null);
}

test('ordinary IM local memory command disabled during reservePocketTurn fails without model fallback', async () => {
  const { role, store, counts, appends, spoken } = localMemoryHarness();
  const finishCalls = [];
  role.reservePocketTurn = async () => committed => { finishCalls.push(committed); };

  const seeded = await sendChat(role, '记住：我喜欢蓝色。', { im: true, textOnly: true });
  assert.equal(seeded.ok, true);
  assert.equal(store.data.memories.length, 1);
  finishCalls.length = 0;

  const startAppend = appends.length;
  role.reservePocketTurn = async () => {
    role.companion.memoryService = () => null;
    return committed => { finishCalls.push(committed); };
  };
  const result = await sendChat(role, '忘记：我喜欢蓝色。', { im: true, textOnly: true });
  assertInvalidatedLocalMemory({ result, counts, spoken, appends, startAppend, role, store, finishCalls, expectedUserText: '忘记：我喜欢蓝色。' });
});

test('ordinary IM local memory command switched to isolated new session during reservePocketTurn fails without model fallback', async () => {
  const { role, store, counts, appends, spoken, session } = localMemoryHarness();
  const finishCalls = [];
  role.reservePocketTurn = async () => committed => { finishCalls.push(committed); };

  const seeded = await sendChat(role, '记住：我喜欢蓝色。', { im: true, textOnly: true });
  assert.equal(seeded.ok, true);
  assert.equal(store.data.memories.length, 1);
  finishCalls.length = 0;

  const startAppend = appends.length;
  role.reservePocketTurn = async () => {
    const isolated = { ...session, memoryPolicy: 'isolated' };
    role.sessionStore.active = () => isolated;
    return committed => { finishCalls.push(committed); };
  };
  const result = await sendChat(role, '忘记：我喜欢蓝色。', { im: true, textOnly: true });
  assert.equal(session.memoryPolicy, 'timeline');
  assertInvalidatedLocalMemory({ result, counts, spoken, appends, startAppend, role, store, finishCalls, expectedUserText: '忘记：我喜欢蓝色。' });
});

test('retried marked local memory command after reservePocketTurn rejection fails when memoryService is disabled', async () => {
  const { role, store, counts, appends, spoken } = localMemoryHarness();
  const finishCalls = [];
  role.reservePocketTurn = async () => committed => { finishCalls.push(committed); };

  const seeded = await sendChat(role, '记住：我喜欢蓝色。', { im: true, textOnly: true });
  assert.equal(seeded.ok, true);
  assert.equal(store.data.memories.length, 1);
  finishCalls.length = 0;

  const startAppend = appends.length;
  role.reservePocketTurn = async () => { throw Error('busy'); };
  const first = await sendChat(role, '忘记：我喜欢蓝色。', { im: true, textOnly: true });
  assert.equal(first.accepted, true);
  assert.equal(first.error, 'busy');
  const last = role.chatSession.at(-1);
  assert.equal(last.role, 'user');
  assert.equal(last.localMemory, true);
  assert.equal(appends.length - startAppend, 1);

  role.companion.memoryService = () => null;
  role.reservePocketTurn = async () => committed => { finishCalls.push(committed); };
  const result = await sendChat(role, { retryId: last.id }, { im: true, textOnly: true });
  assert.equal(role.chatSession.filter(row => row.role === 'user' && row.text === '忘记：我喜欢蓝色。').length, 1);
  assertInvalidatedLocalMemory({ result, counts, spoken, appends, startAppend, role, store, finishCalls, expectedUserText: '忘记：我喜欢蓝色。' });
});

test('scene window local memory command disabled during reservePocketTurn fails without model fallback', async () => {
  const { role, store, counts, appends, spoken } = localMemoryHarness();
  const sceneOptions = { im: true, sceneWindow: role.sceneWindow, scene: { key: 'room', scene: 'room' } };
  const finishCalls = [];
  role.reservePocketTurn = async () => committed => { finishCalls.push(committed); };

  const seeded = await sendChat(role, '记住：我喜欢蓝色。', { im: true, textOnly: true });
  assert.equal(seeded.ok, true);
  assert.equal(store.data.memories.length, 1);
  finishCalls.length = 0;

  const startAppend = appends.length;
  role.reservePocketTurn = async () => {
    role.companion.memoryService = () => null;
    return committed => { finishCalls.push(committed); };
  };
  const result = await sendChat(role, '忘记：我喜欢蓝色。', sceneOptions);
  assertInvalidatedLocalMemory({ result, counts, spoken, appends, startAppend, role, store, finishCalls, expectedUserText: '忘记：我喜欢蓝色。' });
});

test('local memory command returning changed: false with a message still succeeds locally with zero model calls', async () => {
  const { role, store, counts, appends, session } = localMemoryHarness();
  const finishCalls = [];
  role.reservePocketTurn = async () => committed => { finishCalls.push(committed); };

  const start = appends.length;
  const unmatched = await sendChat(role, '忘记：不存在的事情。', { im: true, textOnly: true });
  assertLocalMemoryCommand(appends, start, counts, unmatched, role, session, ['忘记：不存在的事情', '请在角色手记中查找并选择要忘记的内容']);
  assert.equal(finishCalls.length, 1);
  assert.equal(finishCalls[0].length, 2);

  store.data.useMemories = false;
  const pausedStart = appends.length;
  const paused = await sendChat(role, '你还记得我喜欢什么吗？', { im: true, textOnly: true });
  assert.match(paused.text, /已暂停使用长期记忆/);
  assertLocalMemoryCommand(appends, pausedStart, counts, paused, role, session, ['你还记得我喜欢什么吗', '已暂停使用长期记忆']);
  assert.equal(finishCalls.length, 2);
});

test('superseding during reservePocketTurn cancels stale local memory command without clearing newer request state', async () => {
  const { role, store, counts } = localMemoryHarness();
  const finishCalls = [];
  role.reservePocketTurn = async () => committed => { finishCalls.push(committed); };

  const seeded = await sendChat(role, '记住：我喜欢蓝色。', { im: true, textOnly: true });
  assert.equal(seeded.ok, true);
  assert.equal(store.data.memories.length, 1);
  finishCalls.length = 0;

  const firstEntered = Promise.withResolvers<void>();
  const firstRelease = Promise.withResolvers<void>();
  const secondEntered = Promise.withResolvers<void>();
  const secondRelease = Promise.withResolvers<void>();
  let reserveTurn = 0;
  role.reservePocketTurn = async () => {
    reserveTurn++;
    if (reserveTurn === 1) {
      firstEntered.resolve();
      await firstRelease.promise;
    }
    return committed => { finishCalls.push(committed); };
  };
  const baseReplyTurn = role.AI.replyTurn;
  role.AI.replyTurn = async request => {
    secondEntered.resolve();
    await secondRelease.promise;
    return baseReplyTurn(request);
  };

  const first = sendChat(role, '忘记：我喜欢蓝色。', { im: true, textOnly: true });
  await firstEntered.promise;

  const second = sendChat(role, '等等', { im: true, textOnly: true });
  assert.ok(role.chatPlayback.submission !== null);
  firstRelease.resolve();

  const firstResult = await first;
  assert.deepEqual(firstResult, { accepted: true, superseded: true });
  assert.equal(store.data.memories.length, 1);
  assert.equal(finishCalls[0], undefined);

  await secondEntered.promise;
  assert.ok(role.chatController !== null);
  assert.ok(role.chatPlayback.submission !== null);
  secondRelease.resolve();

  const secondResult = await second;
  assert.equal(secondResult.ok, true);
  assert.equal(counts.replyTurn, 1);
  assert.equal(store.data.memories.length, 1);
  assert.equal(finishCalls.length, 2);
  assert.equal(role.chatController, null);
  assert.equal(role.chatPlayback.submission, null);
});

test('SQLite reopen preserves marked local memory row for retry across failure, recovery and completion', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { SessionStore } = require('../../dist/runtime/session-store.cjs');
  const { ProfileDatabase } = require('../../dist/runtime/platform/profile-database.cjs');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-local-memory-retry-'));
  const file = path.join(dir, 'desket.db');
  const profile = { profileId: 'profile-1', characterId: 'test.role', name: '测试角色' };
  let database = new ProfileDatabase(file);
  try {
    const initialStore = new SessionStore(database, profile);
    const { role, store, counts, spoken } = localMemoryHarness();
    role.sessionStore = initialStore;
    const finishCalls = [];
    const baseMemoryService = role.companion.memoryService;

    role.companion.localMemory({ id: 'seed-1', text: '记住：我喜欢蓝色。', time: 1000 }, initialStore.active())?.commit();
    assert.equal(store.data.memories.length, 1);

    role.reservePocketTurn = async () => {
      role.companion.memoryService = () => null;
      return committed => { finishCalls.push(committed); };
    };
    const first = await sendChat(role, '忘记：我喜欢蓝色。', { im: true, textOnly: true });
    assert.equal(first.accepted, true);
    assert.equal(first.error, '未执行本地记忆操作，请检查记忆服务和会话设置');
    assert.equal(store.data.memories.length, 1);
    assert.deepEqual(counts, { prepareMemories: 0, generateTurn: 0, replyTurn: 0, afterChat: 0 });
    assert.equal(spoken.length, 0);
    assert.equal(finishCalls.length, 1);
    assert.equal(finishCalls[0], undefined);
    const retryId = role.chatSession.at(-1).id;

    database.close();
    database = new ProfileDatabase(file);
    const reloaded = new SessionStore(database, profile);
    role.sessionStore = reloaded;
    role.chatSession = reloaded.readMessages();

    assert.equal(role.chatSession.length, 1);
    assert.equal(role.chatSession[0].id, retryId);
    assert.equal(role.chatSession[0].localMemory, true);
    assert.deepEqual(reloaded.historyForContext(), []);

    role.reservePocketTurn = async () => committed => { finishCalls.push(committed); };
    const second = await sendChat(role, { retryId }, { im: true, textOnly: true });
    assert.equal(second.accepted, true);
    assert.equal(second.error, '未执行本地记忆操作，请检查记忆服务和会话设置');
    assert.equal(store.data.memories.length, 1);
    assert.equal(reloaded.readMessages().filter(row => row.role === 'user').length, 1);
    assert.deepEqual(counts, { prepareMemories: 0, generateTurn: 0, replyTurn: 0, afterChat: 0 });

    role.companion.memoryService = baseMemoryService;
    const third = await sendChat(role, { retryId }, { im: true, textOnly: true });
    assert.equal(third.accepted, true);
    assert.equal(third.ok, true);
    assert.equal(third.localOnly, true);
    assert.equal(store.data.memories.length, 0);
    assert.equal(reloaded.readMessages().filter(row => row.role === 'user').length, 1);
    assert.equal(reloaded.readMessages().at(-1).role, 'assistant');
    assert.equal(reloaded.readMessages().at(-1).localMemory, true);
    assert.deepEqual(reloaded.historyForContext(), []);
    assert.deepEqual(counts, { prepareMemories: 0, generateTurn: 0, replyTurn: 0, afterChat: 0 });

    const fourth = await sendChat(role, { retryId }, { im: true, textOnly: true });
    assert.equal(fourth.error, '会话已更新');
  } finally {
    database.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function imMemoryHarness(replyTurn: (request: any) => Promise<any> = async () => '好的') {
  const { Companion } = require('../../dist/runtime/companion-runtime.cjs');
  const { defaults } = require('../../dist/runtime/companion-store.cjs');
  const { hash } = require('../../dist/runtime/companion-store.cjs');
  const { ReplyInteractionGuard } = require('../../dist/runtime/reply-interaction.cjs');
  const session = { id: 's1', timelineId: 't1', timelineOrder: 1, createdAt: 100, memoryPolicy: 'timeline', summary: '' };
  const store = {
    data: { ...defaults(), automaticMemory: true, routes: { ...defaults().routes, memory: { provider: 'chat', enabled: true, baseUrl: 'https://example.test/v1', model: 'mem-model', prompt: '' } } },
    revision: 0,
    error: null,
    change(fn: (d: any) => void) { fn(this.data); this.revision++; },
  };
  const target = () => {
    const r = store.data.routes.memory;
    return store.data.onlineChat !== false && r.enabled && r.model && r.baseUrl ? hash(JSON.stringify([r.baseUrl, r.model])) : '';
  };
  store.data.memoryConsent = target();
  const afterChatCalls: any[] = [];
  const memoryOwner = 'mem-owner-1';
  const memoryService = {
    owner: memoryOwner,
    retrieve: () => [],
    afterChat(_owner: any, user: any, successful: boolean, batch?: any[]) {
      afterChatCalls.push({ user, successful, batch });
    },
  };
  const harness = fixture(replyTurn);
  const role: any = harness.role;
  role.replyInteraction = new ReplyInteractionGuard();
  role.chatPlayback = { done: null, controller: null, locked: false };
  role.replySpeed = 'slow';
  role.sessionStore = {
    active: () => session,
    append: (id: any, rows: any[], options: any) => harness.stored.push({ id, rows: rows.map((r: any) => ({ ...r })), options }),
    historyForContext: () => [],
  };
  Object.assign(role.companion, {
    store,
    memoryCleared: 0,
    memoryService: () => memoryService,
    memoryTarget: target,
    localMemory: Companion.prototype.localMemory,
    change(fn: (d: any) => void) { store.change(fn); },
    cancel() {},
    afterChat(user: any, assistant: any, context = '', successful = true, analyzePresentation = false, batch?: any[]) {
      store.change((d: any) => { d.proactive.lastChat = role.platform.now(); });
      role.companion.memoryService()?.afterChat(role.companion, user, successful, batch);
      void assistant; void context; void analyzePresentation;
    },
  });
  let time = 1000;
  role.platform.now = () => ++time;
  return { ...harness, role, session, store, memoryService, afterChatCalls, setSession: (s: any) => { Object.assign(session, s); } };
}

test('IM rapid sends (port cat -> white -> name) across collect and model wait inherit one ordered batch', async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let calls = 0;
  const h = imMemoryHarness(async () => {
    calls++;
    if (calls === 1) { entered.resolve(); await release.promise; return '旧回复'; }
    return '雪球很可爱';
  });
  const send = (value: any) => sendChat(h.role, value, { im: true, textOnly: true });
  const p1 = send('港口捡到小猫');
  const p2 = send('白色的');
  await entered.promise;
  const p3 = send('给它取名雪球');
  release.resolve();
  await Promise.all([p1, p2, p3]);
  assert.equal(h.afterChatCalls.length, 1);
  assert.equal(h.afterChatCalls[0].successful, true);
  assert.deepEqual(
    h.afterChatCalls[0].batch.map((r: any) => r.text),
    ['港口捡到小猫', '白色的', '给它取名雪球'],
  );
  const userRows = h.role.chatSession.filter((r: any) => r.role === 'user');
  assert.deepEqual(h.afterChatCalls[0].batch.map((r: any) => r.id), userRows.map((r: any) => r.id));
  assert.deepEqual(h.afterChatCalls[0].batch.map((r: any) => r.time), userRows.map((r: any) => r.time));
  assert.deepEqual(h.afterChatCalls[0].batch.every((r: any) => r.origin.sessionId === 's1' && r.origin.timelineId === 't1'), true);
});

test('IM tail-blocked turn freezes its batch at first delivery so a following send does not cross batches', async () => {
  const h = imMemoryHarness();
  const { ReplyInteractionGuard } = require('../../dist/runtime/reply-interaction.cjs');
  h.role.replyInteraction = new ReplyInteractionGuard();
  h.role.replySpeed = 'fast';
  h.role.notify = (msg: string) => { throw Error(msg); };
  h.role.speak = (message: any, delivery: any) => {
    h.spoken.push({ message, delivery });
    h.role.replyInteraction.begin(delivery, message);
    return { status: 'awaiting-receipt', id: message.id };
  };
  let turn = 0;
  h.role.companion.generateTurn = async () => {
    turn++;
    if (turn === 1) {
      return {
        text: '甲乙丙',
        plan: { intent: 'respond' },
        dialoguePlan: { version: 1, continuation: 'await-user', beats: [{ kind: 'message', text: '甲' }, { kind: 'message', text: '乙丙', pauseMs: 1 }] },
        presentation: [],
      };
    }
    return { text: '收到', plan: { intent: 'respond' }, presentation: [] };
  };
  await sendChat(h.role, '第一批消息', { im: true });
  assert.equal(h.spoken.length, 1);
  assert.equal(h.afterChatCalls.length, 0);
  // Immediately send next message while first turn tail is blocked on receipt!
  const second = sendChat(h.role, '第二批消息', { im: true });
  h.role.replyInteraction.finish('desktop', h.spoken[0].message.id);
  await second;
  await h.role.chatPlayback.done;
  assert.equal(h.afterChatCalls.length, 2);
  assert.deepEqual(h.afterChatCalls[0].batch.map((r: any) => r.text), ['第一批消息']);
  assert.deepEqual(h.afterChatCalls[1].batch.map((r: any) => r.text), ['第二批消息']);
});

test('IM failure preserves retry chain only for matching retryId; unrelated input clears it; reopened retry skips auto-enqueue', async () => {
  const h = imMemoryHarness();
  h.role.replySpeed = 'fast';
  let fail = true;
  h.role.companion.generateTurn = async () => {
    if (fail) throw Error('离线');
    return { text: '恢复了', plan: null, presentation: [] };
  };
  const send = (v: any) => sendChat(h.role, v, { im: true, textOnly: true });
  const r1 = send('第一句');
  const r2 = await send('第二句');
  await r1;
  assert.ok(r2.error && r2.accepted);
  assert.equal(h.afterChatCalls.length, 0);
  const retryId = h.role.chatSession.at(-1).id;
  // Rejected input must not clear retry capture.
  await assert.rejects(() => send('   '), /1–2000/);
  fail = false;
  assert.equal((await send({ retryId })).ok, true);
  assert.equal(h.afterChatCalls.length, 1);
  assert.deepEqual(h.afterChatCalls[0].batch.map((r: any) => r.text), ['第一句', '第二句']);

  // Unrelated new input clears a failed retry chain instead of inheriting it.
  fail = true;
  const f1 = await send('失败句');
  assert.ok(f1.error);
  fail = false;
  assert.equal((await send('新话题')).ok, true);
  assert.equal(h.afterChatCalls.length, 2);
  assert.deepEqual(h.afterChatCalls[1].batch.map((r: any) => r.text), ['新话题']);

  // Reopened retry (no in-memory retryCapture) allows chat retry without auto-enqueue.
  const orphanId = 'reopened-msg-1';
  h.role.chatSession.push({ id: orphanId, turnId: 't-old', sequence: 0, time: 500, channel: 'desktop', role: 'user', text: '重开前旧消息' });
  const retried = await send({ retryId: orphanId });
  assert.equal(retried.ok, true);
  assert.equal(h.afterChatCalls.length, 3);
  assert.deepEqual(h.afterChatCalls[2].batch, []);
});

test('IM local memory commands break capture chain and A01 commands never enqueue', async () => {
  const h = imMemoryHarness();
  h.role.replySpeed = 'slow';
  const send = (v: any) => sendChat(h.role, v, { im: true, textOnly: true });
  const p1 = send('被打断的普通消息');
  const p2 = send('记住：我喜欢喝红茶');
  const p3 = send('忘记：我喜欢喝红茶');
  await Promise.all([p1, p2, p3]);
  assert.equal(h.afterChatCalls.length, 0);
  h.role.replySpeed = 'fast';
  assert.equal((await send('之后的新消息')).ok, true);
  assert.equal(h.afterChatCalls.length, 1);
  assert.deepEqual(h.afterChatCalls[0].batch.map((r: any) => r.text), ['之后的新消息']);
});

test('IM sceneWindow follows sceneWindow branch with storyKey and consent revoke stops enqueue', async () => {
  const h = imMemoryHarness();
  h.role.replySpeed = 'fast';
  h.role.sceneWindow = { isDestroyed: () => false };
  h.setSession({ storyKey: 'chapter-1' });
  h.role.currentStory = () => ({ choices: [{ key: 'chapter-1', id: 'c1', label: '第一章' }], resolve: () => ({ context: 'ctx' }) });
  // Scene window ignores storyKey per dialogue-engine branch.
  const sceneOk = await sendChat(h.role, '情景窗口消息', { im: true, sceneWindow: h.role.sceneWindow, scene: { key: 'room', scene: 'room' } });
  assert.equal(sceneOk.ok, true);
  assert.equal(h.afterChatCalls.length, 1);
  assert.deepEqual(h.afterChatCalls[0].batch.map((r: any) => r.text), ['情景窗口消息']);

  // Ordinary IM with storyKey is excluded from memory capture.
  const storyReply = await sendChat(h.role, '剧情模式消息', { im: true, textOnly: true });
  assert.equal(storyReply.ok, true);
  assert.equal(h.afterChatCalls.length, 1);

  // Switch back to daily chat and revoke consent mid-flight -> reply delivers, but batch is empty.
  h.setSession({ storyKey: undefined });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  h.role.AI.replyTurn = async () => { entered.resolve(); await release.promise; return '收到'; };
  const pending = sendChat(h.role, '撤权前输入', { im: true, textOnly: true });
  await entered.promise;
  delete h.store.data.memoryConsent;
  release.resolve();
  assert.equal((await pending).ok, true);
  assert.equal(h.afterChatCalls.length, 2);
  assert.deepEqual(h.afterChatCalls[1].batch, []);
});

test('IM structured action keeps original text and late clearPendingChat breaks chain', async () => {
  const h = imMemoryHarness();
  h.role.replySpeed = 'fast';
  const r = await sendChat(h.role, { dialogue: '早安', action: '挥手' }, { im: true, textOnly: true });
  assert.equal(r.ok, true);
  assert.equal(h.afterChatCalls.length, 1);
  assert.equal(h.afterChatCalls[0].batch.length, 1);
  assert.match(h.afterChatCalls[0].batch[0].text, /早安/);
  assert.match(h.afterChatCalls[0].batch[0].text, /挥手/);

  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  h.role.AI.replyTurn = async () => { entered.resolve(); await release.promise; return '嗯'; };
  const p = sendChat(h.role, '清空前输入', { im: true, textOnly: true });
  await entered.promise;
  h.role.companion.memoryCleared++;
  release.resolve();
  await p;
  assert.equal(h.afterChatCalls.length, 2);
  assert.deepEqual(h.afterChatCalls[1].batch, []);
});

test('IM session switch breaks capture chain and late superseded finally keeps newer submission', async () => {
  const h = imMemoryHarness();
  h.role.replySpeed = 'slow';
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let calls = 0;
  h.role.AI.replyTurn = async () => {
    calls++;
    if (calls === 1) { entered.resolve(); await release.promise; return '旧'; }
    return '新';
  };
  const first = sendChat(h.role, '会话1消息', { im: true, textOnly: true });
  await entered.promise;
  h.setSession({ id: 's2', timelineId: 't2', timelineOrder: 1, createdAt: 200 });
  const second = sendChat(h.role, '会话2消息', { im: true, textOnly: true });
  assert.ok(h.role.chatPlayback.submission !== null);
  release.resolve();
  assert.deepEqual(await first, { accepted: true, superseded: true });
  assert.ok(h.role.chatPlayback.submission !== null);
  assert.equal((await second).ok, true);
  assert.equal(h.role.chatPlayback.submission, null);
  assert.equal(h.afterChatCalls.length, 1);
  assert.deepEqual(h.afterChatCalls[0].batch.map((r: any) => r.text), ['会话2消息']);
  assert.equal(h.afterChatCalls[0].batch[0].origin.sessionId, 's2');
});

test('MEM-06: textOnly delivers proposal immediately for rapid follow-ups; speech deferred or awaiting-receipt never qualifies early', async () => {
  const h = imMemoryHarness();
  const target = h.role.companion.memoryTarget();
  h.role.replySpeed = 'fast';
  h.role.companion.store.data.memoryConsent = target;
  h.role.companion.store.data.memoryContextConsent = target;
  let deliveredProposal: any = null;
  h.role.companion.recordDeliveredProposal = (proposal: any) => { deliveredProposal = proposal; };
  h.role.companion.clearDeliveredProposal = () => { deliveredProposal = null; };
  h.role.companion.getProposalForCapture = (eligibility: any) =>
    deliveredProposal && !deliveredProposal.hasUnverifiablePart && deliveredProposal.refs.length > 0 && deliveredProposal.target === eligibility.target
      ? { contextConsent: eligibility.target, contextRefs: deliveredProposal.refs.slice() }
      : null;

  // 1. textOnly turn delivers assistant proposal -> next two rapid sends share it.
  h.role.AI.replyTurn = async () => '下周六一起去看海吧';
  const turn1 = await sendChat(h.role, '周末有空吗', { im: true, textOnly: true });
  assert.equal(turn1.ok, true);
  assert.ok(deliveredProposal);
  assert.equal(deliveredProposal.refs.length, 1);
  const proposalId = deliveredProposal.refs[0].id;

  const entered2 = Promise.withResolvers<void>();
  const release2 = Promise.withResolvers<void>();
  let callNum = 0;
  h.role.AI.replyTurn = async () => {
    callNum++;
    if (callNum === 1) { entered2.resolve(); await release2.promise; return '好啊那我们说定了'; }
    return '十点见';
  };
  const sendA = sendChat(h.role, '好啊，我答应你', { im: true, textOnly: true });
  await entered2.promise;
  const sendB = sendChat(h.role, '几点出发？', { im: true, textOnly: true });
  release2.resolve();
  await Promise.all([sendA, sendB]);
  const lastBatch = h.afterChatCalls.at(-1).batch;
  assert.equal(lastBatch.length, 2);
  assert.deepEqual(lastBatch[0].contextRefs.map((r: any) => r.id), [proposalId]);
  assert.deepEqual(lastBatch[1].contextRefs.map((r: any) => r.id), [proposalId]);
  assert.equal(lastBatch[0].contextConsent, target);

  // 2. Speech deferred must clear/block proposal without falling back to earlier turn.
  h.role.speak = () => ({ status: 'deferred' });
  h.role.AI.replyTurn = async () => '延迟未交付的提议';
  const turnDeferred = await sendChat(h.role, '再说一句', { im: true, textOnly: false });
  assert.equal(turnDeferred.ok, true);
  assert.equal(deliveredProposal?.hasUnverifiablePart === true || deliveredProposal === null, true);
  assert.equal(h.role.companion.getProposalForCapture({ target }), null);

  // 3. Speech awaiting-receipt must NOT qualify until waitFor resolves true.
  let finishReceipt: ((played: boolean) => void) | undefined;
  h.role.replyInteraction.waitFor = () => new Promise<boolean>(resolve => { finishReceipt = resolve; });
  h.role.speak = (line: any) => ({ status: 'awaiting-receipt', id: line.id });
  h.role.AI.replyTurn = async () => '需要收据的提议';
  const turnAwait = await sendChat(h.role, '播报测试', { im: true, textOnly: false });
  assert.equal(turnAwait.ok, true);
  assert.equal(h.role.companion.getProposalForCapture({ target }), null);
  assert.ok(finishReceipt);
  finishReceipt!(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.role.companion.getProposalForCapture({ target })?.contextRefs.length, 1);
});
