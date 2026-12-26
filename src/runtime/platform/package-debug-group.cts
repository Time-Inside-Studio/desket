const { randomUUID }: typeof import('node:crypto') = require('node:crypto');
const { groupRecord, groupPrompt } = require('./group-dialogue.cjs');
const Transport = require('../model-transport.cjs');
const Content = require('../model-content.cjs');
const Worldbook = require('../collection-worldbook-model.cjs');

type Fields = Record<string, any>;
type Model = { baseUrl: string; model: string; key: string; provider: string };
type Actor = { pack: any; services: any; collection?: any; worldbook?: any; revision: string; stateRules: any };

async function groupTest(actors: Actor[], args: Fields, model: Model | undefined, signal: AbortSignal, time: number, spoilers: boolean) {
  const { topic, text, generate = false } = args;
  if (actors.length < 2 || actors.length > 4 || typeof topic !== 'string' || !topic.trim() || topic.length > 500 || typeof text !== 'string' || !text.trim() || text.length > 2000 || typeof generate !== 'boolean') throw Error('Provide two to four characters, a topic and an input');
  if (generate && !model) throw Error('Configure a development model first');
  const participants = actors.map(({ pack }) => ({ characterId: pack.manifest.characterId, name: pack.manifest.name, version: pack.manifest.packageVersion }));
  const session: Fields = { id: randomUUID(), topic, status: 'completed', started: time, ended: time, participants, lines: [{ id: randomUUID(), speaker: 'user', name: '你', kind: 'user', text, time }] };
  const turns = [];
  for (const actor of actors) {
    if (signal.aborted) throw Error('Group test cancelled');
    const { pack, services, collection, worldbook } = actor;
    const state = actor.stateRules.defaults(time);
    const canon = services.canon;
    const context = canon.normalizeContext({ latestText: text, text, recentMessages: session.lines.map((line: Fields) => ({ role: line.kind, content: line.text })), settings: state.settings, story: state.story });
    const evidence = canon.buildContext({ ...context, relevantOnly: true }, 3);
    const selected = worldbook ? Worldbook.select({ ...worldbook, workspace: { ...worldbook.workspace, spoilers } }, require('../worldbook.cjs').empty(pack.manifest.characterId), text) : { text: '', entries: [] };
    const speaker = { characterId: pack.manifest.characterId, name: pack.manifest.name, profile: pack.read('profile'), persona: pack.read('persona'), preferences: state.character, collection: collection && { ...collection.documents.relations, spoilers } };
    const messages = groupPrompt(session, speaker, [evidence.evidence, selected.text].filter(Boolean).join('\n'));
    const turn: Fields = { characterId: speaker.characterId, revision: actor.revision, messages, evidenceIds: evidence.sourceIds || [], worldbookIds: selected.entries.filter((entry: Fields) => entry.included).map((entry: Fields) => entry.id) };
    if (generate) {
      const response = await Transport.chatRequest(Transport.endpoint(model!.baseUrl, model!.provider), { provider: model!.provider, key: model!.key, body: { model: model!.model, messages, max_tokens: 1024, temperature: 0.8 }, signal, timeoutMs: 30000, profile: 'chat' });
      const content = Content.inspect(response);
      if (content.error || signal.aborted) throw Error('Group response unavailable');
      const review = canon.validateResponse(content.text, context);
      const reply = review.ok ? content.text : canon.fallback(context, review).text;
      turn.reply = reply.slice(0, 2000); turn.validation = review; turn.usage = response.usage;
      session.lines.push({ id: randomUUID(), kind: 'assistant', speaker: speaker.characterId, name: speaker.name, text: turn.reply, time });
    }
    turns.push(turn);
  }
  return { generated: generate, participants, turns, record: groupRecord(session) };
}

module.exports = { groupTest };
