const { createHash, randomUUID }: typeof import('node:crypto') = require('node:crypto');
const { mkdtempSync, watch }: typeof import('node:fs') = require('node:fs');
const { tmpdir }: typeof import('node:os') = require('node:os');
const { join, dirname, basename }: typeof import('node:path') = require('node:path');

const Project = require('./package-project.cjs');
const Files = require('./package-files.cjs');
const Contract = require('./package-contract.cjs');
const { CharacterPack } = require('../character-pack.cjs');
const { createRoleDialogue } = require('../core-role-dialogue.cjs');
const { generateDialogue } = require('../model-dialogue.cjs');
const Worldbook = require('../collection-worldbook-model.cjs');
const Transport = require('../model-transport.cjs');
const Expression = require('../expression.js');

type Fields = Record<string, any>;
type Model = { baseUrl: string; model: string; key: string; provider: string };
type ProjectPaths = { character: string; collection?: string };
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const fail = (message: string) => Object.assign(Error(message), { code: 'pkg-debug' });
const check = (condition: unknown, message: string) => { if (!condition) throw fail(message); };

function modelConfig(value: Fields = {}): Model | undefined {
  if (!value.baseUrl && !value.model && !value.key) return undefined;
  const { baseUrl, model, key = '', provider = 'chat' } = value;
  check(typeof baseUrl === 'string' && typeof model === 'string' && model.trim().length > 0 && model.length <= 500 && typeof key === 'string' && key.length <= 4000, 'Invalid development model configuration');
  Transport.endpoint(baseUrl, provider);
  return { baseUrl, model, key, provider };
}

function environmentModel() {
  return modelConfig({ baseUrl: process.env.DESKET_DEBUG_MODEL_URL, model: process.env.DESKET_DEBUG_MODEL, key: process.env.DESKET_DEBUG_MODEL_KEY, provider: process.env.DESKET_DEBUG_MODEL_PROVIDER });
}

async function snapshotProject(file: string, destination: string, kind: string) {
  const project = Project.project(file);
  check(project.manifest.packageType === kind, `Expected ${kind} project`);
  const plan = await Project.check(project);
  await Files.copyIndexed(project.source, destination, plan.index);
  return plan;
}

async function loadSnapshot(paths: ProjectPaths, root: string) {
  const directory = mkdtempSync(join(root, 'revision-'));
  let services: any, stateRules: any, composition: any;
  try {
    const characterRoot = join(directory, 'character');
    const character = await snapshotProject(paths.character, characterRoot, 'character');
    const pack = new CharacterPack(characterRoot);
    pack.validate();
    check(character.manifest.contentManifest === 'payload/character-pack.json' && pack.manifest.characterId === character.manifest.packageId && pack.manifest.packageVersion === character.manifest.version, 'Character project identity mismatch');
    let collection: any, story: any, worldbook: any, collectionPlan: any;
    if (paths.collection) {
      const collectionRoot = join(directory, 'collection');
      collectionPlan = await snapshotProject(paths.collection, collectionRoot, 'collection');
      collection = require('./collection-package.cjs').loadPayload(collectionRoot, collectionPlan.manifest.contentManifest, collectionPlan.index);
      const member = collection.manifest.members.find((row: Fields) => row.characterId === pack.manifest.characterId);
      check(member && collection.manifest.collectionId === pack.manifest.presentation.collectionId && collectionPlan.manifest.packageId === collection.manifest.collectionId, 'Collection membership mismatch');
      if (pack.manifest.entrypoints.storyStates) {
        const card = pack.read('storyStates');
        check(collection.documents.timeline?.format === 'desket-story-timeline' && (!member.entityId || member.entityId === card.entityId), 'Story timeline or entity mismatch');
        story = require('../core-story-timeline.cjs').compileTimeline(collection.documents.timeline).bind(card, pack.manifest.characterId);
      }
      if (collection.documents.worldbook) {
        const { base } = Worldbook.packageBase(collection.manifest.collectionId, collection.manifest.name, collection.documents.worldbook);
        worldbook = { base, workspace: Worldbook.empty(base), member: true, revision: base.version };
      }
    }
    composition = require('../composition.js').createComposition({ rules: pack.read('appearanceRules'), expression: Expression });
    services = createRoleDialogue({ manifest: pack.manifest, platform: { readResource: (name: string) => pack.read(name) }, composition, boundaries: Expression.boundaries, hash });
    const daily = require('../daily-factory.cjs').createDaily({ behavior: pack.read('behavior'), canon: services.canon });
    stateRules = require('../state.cjs').createStateContext({ characterId: pack.manifest.characterId, adapter: pack.manifest.runtime.adapter, appearance: pack.read('appearance'), persona: pack.read('persona'), appearanceRules: pack.read('appearanceRules'), services: { ...services, daily } });
    const revision = hash(JSON.stringify([character.manifest, character.index, collectionPlan?.manifest, collectionPlan?.index]));
    return { pack, services, stateRules, composition, story, worldbook, revision, close() { stateRules.dispose(); services.interaction.dispose(); composition.dispose(); Files.removeOwned(root, directory); } };
  } catch (error) {
    stateRules?.dispose(); services?.interaction?.dispose(); composition?.dispose(); Files.removeOwned(root, directory); throw error;
  }
}

type Snapshot = Awaited<ReturnType<typeof loadSnapshot>>;

class PackageDebugSession {
  private root = mkdtempSync(join(tmpdir(), 'desket-package-debug-'));
  private snapshot?: Snapshot;
  private paths?: ProjectPaths;
  private state: any;
  private node?: string;
  private scene = 'home';
  private spoilers = false;
  private history: { role: string; content: string }[] = [];
  private traces: Fields[] = [];
  private latest: Fields | null = null;
  private queue = Promise.resolve();
  private controller = new AbortController();
  private closed = false;
  private reloadError?: string;
  private watchers: import('node:fs').FSWatcher[] = [];
  private reloadTimer?: ReturnType<typeof setTimeout>;
  constructor(private model?: Model) {}

  call(name: string, input: Fields = {}, signal?: AbortSignal): Promise<any> {
    const run = this.queue.then(async () => {
      check(!this.closed && !signal?.aborted, 'Development session closed or cancelled');
      return this.execute(name, input, signal ? AbortSignal.any([signal, this.controller.signal]) : this.controller.signal);
    });
    this.queue = run.then(() => {}, () => {});
    return run;
  }

  private async load(paths: ProjectPaths, reset: boolean) {
    const candidate = await loadSnapshot(paths, this.root);
    const prior = this.snapshot;
    if (!reset && prior?.revision === candidate.revision) { candidate.close(); this.reloadError = undefined; return this.status(); }
    try {
      if (!reset) check(candidate.pack.manifest.characterId === prior?.pack.manifest.characterId, 'Character identity changed; reopen the project');
      const state = reset ? candidate.stateRules.defaults() : candidate.stateRules.normalize(this.state);
      if (this.node && !reset) { check(candidate.story, 'Story timeline removed; reset the test context first'); candidate.story.resolve(this.node); }
      this.snapshot = candidate; this.paths = paths; this.state = state; this.reloadError = undefined;
      if (reset) this.reset();
    } catch (error) { candidate.close(); throw error; }
    prior?.close();
    if (reset) this.watchProjects(paths);
    return this.status();
  }

  private stopWatching() {
    clearTimeout(this.reloadTimer);
    for (const watcher of this.watchers) watcher.close();
    this.watchers = [];
  }

  private watchProjects(paths: ProjectPaths) {
    this.stopWatching();
    const changed = () => {
      clearTimeout(this.reloadTimer);
      this.reloadTimer = setTimeout(() => { void this.call('reload_project').catch(() => {}); }, 300);
      this.reloadTimer.unref();
    };
    try {
      for (const file of [paths.character, paths.collection].filter(Boolean)) {
        const project = Project.project(file);
        const descriptor = watch(dirname(project.file), (_event, name) => { if (!name || name === basename(project.file)) changed(); });
        this.watchers.push(descriptor);
        this.watchers.push(watch(project.source, { recursive: true }, changed));
      }
      for (const watcher of this.watchers) { watcher.unref(); watcher.on('error', () => this.stopWatching()); }
    } catch { this.stopWatching(); }
  }

  private reset() {
    this.state = this.snapshot!.stateRules.defaults(); this.node = undefined; this.scene = 'home'; this.spoilers = false; this.history = []; this.latest = null; this.traces = [];
  }

  private status() {
    const pack = this.snapshot?.pack;
    return { opened: !!pack, revision: this.snapshot?.revision, characterId: pack?.manifest.characterId, name: pack?.manifest.name, model: this.model?.model, node: this.node, choices: this.snapshot?.story?.choices ?? [], settings: this.state?.settings, history: this.history, latest: this.latest && { id: this.latest.id, revision: this.latest.revision, reply: this.latest.reply }, reloadError: this.reloadError, watching: this.watchers.length > 0 };
  }

  private record(trace: Fields) {
    const result = { id: randomUUID(), revision: this.snapshot!.revision, ...trace };
    this.traces.push(result); if (this.traces.length > 40) this.traces.shift();
    this.latest = result; return result;
  }

  private async dialogue(text: string, inspect: boolean, signal: AbortSignal) {
    check(typeof text === 'string' && text.trim().length > 0 && text.length <= 2000, 'Invalid dialogue input');
    check(inspect || this.model, 'Configure a development model before sending messages');
    const { services, pack, story, worldbook } = this.snapshot!;
    const { canon, mood, touchDialogue } = services;
    const position = this.node ? story.resolve(this.node, text) : undefined;
    const trace: Fields = { type: inspect ? 'context' : 'dialogue', input: text, story: position, evidenceIds: [], entrypoints: pack.manifest.entrypoints, diagnostics: {} };
    const stop = Error('context-ready');
    const model = this.model;
    const bodyConfig = { ...this.state.ai, ...this.state.character, model: model?.model || 'offline-preview', baseUrl: model?.baseUrl, provider: model?.provider, memoryPolicy: 'isolated', scene: this.scene, storyContext: position?.context, collectionWorldbook: worldbook && { ...worldbook, workspace: { ...worldbook.workspace, spoilers: this.spoilers } }, worldbook: require('../worldbook.cjs').empty(pack.manifest.characterId) };
    try {
      const reply = await generateDialogue({ text, config: bodyConfig, history: this.history, stats: this.state, structured: true, onResult: (result: Fields) => { trace.validation = result; } }, {
        now: Date.now, active: () => !signal.aborted, adapter: pack.manifest.runtime.adapter, persona: pack.read('persona'),
        canon: { ...canon, buildContext(context: Fields, limit: number) { const result = canon.buildContext(context, limit); trace.evidenceIds = result.sourceIds || []; return result; } },
        mood, touchDialogue, selectCollection: Worldbook.select, text: require('../reply-text.cjs'),
        decode: (content: string, onFullText: (text: string) => void) => require('../dialogue-result.cjs').decode(content, { mood, onFullText }),
        note: (detail: Fields) => Object.assign(trace.diagnostics, detail),
        async request(body: Fields, onDelta: (delta: string) => void) {
          trace.prompt = body;
          if (inspect) throw stop;
          const response = await Transport.chatRequest(Transport.endpoint(model!.baseUrl, model!.provider), { provider: model!.provider, key: model!.key, body, signal, timeoutMs: 30000, profile: 'chat', onDelta });
          trace.usage = response?.usage;
          trace.rawReply = require('../model-content.cjs').inspect(response).text;
          return response;
        },
      });
      if (!inspect) {
        check(!signal.aborted, 'Dialogue cancelled');
        trace.reply = typeof reply === 'string' ? { text: reply } : reply;
        this.history = [...this.history, { role: 'user', content: text }, { role: 'assistant', content: trace.reply.text }].slice(-40);
      }
    } catch (error) { if (error !== stop) throw error; }
    return this.record(trace);
  }

  private preview() {
    const { pack, composition } = this.snapshot!;
    const appearance = pack.read('appearance');
    const bundle = composition.resolve(appearance, this.state.settings);
    const emotion = this.latest?.reply?.emotion || this.latest?.reply?.presentation?.[0]?.emotion || 'neutral';
    const ids = [...new Set<string>([...bundle.ids, ...composition.faceIds(bundle, { emotion })])];
    const layers = ids.map(id => appearance.composition.assets[id]).filter(asset => asset && !asset.restricted).sort((a,b) => a.order - b.order).map(asset => ({ x: asset.x, y: asset.y, width: asset.width, height: asset.height, image: 'data:image/png;base64,' + Files.read(pack.file(asset.file), Contract.LIMITS.character.file).toString('base64') }));
    return { revision: this.snapshot!.revision, width: bundle.info.width, height: bundle.info.height, layers, reply: this.latest?.reply };
  }

  private async execute(name: string, input: Fields, signal: AbortSignal) {
    if (name === 'get_status') return this.status();
    if (name === 'open_project') { check(typeof input.character === 'string' && (!input.collection || typeof input.collection === 'string'), 'Invalid project paths'); return this.load({ character: input.character, collection: input.collection }, true); }
    if (name === 'close_project') { this.stopWatching(); this.snapshot?.close(); this.snapshot = undefined; this.paths = undefined; this.state = undefined; this.latest = null; this.history = []; this.traces = []; this.node = undefined; return this.status(); }
    check(this.snapshot, 'Open a project first');
    if (name === 'reload_project') { try { return await this.load(this.paths!, false); } catch (error) { this.reloadError = (error as Error).message; throw error; } }
    if (name === 'reset_session') { this.reset(); return this.status(); }
    if (name === 'get_trace') { const trace = input.id ? this.traces.find(row => row.id === input.id) : this.latest; check(trace, 'Trace unavailable'); return trace; }
    if (name === 'get_preview') return this.preview();
    if (name === 'set_context') {
      const state = structuredClone(this.state);
      if (input.settings) state.settings = this.snapshot!.stateRules.validateSettings(input.settings, state.settings);
      for (const key of ['hunger', 'energy', 'cleanliness']) if (input[key] !== undefined) { check(Number.isFinite(input[key]) && input[key] >= 0 && input[key] <= 100, 'Invalid care value'); state[key] = input[key]; }
      if (input.node !== undefined) { if (input.node !== null) { check(this.snapshot!.story && typeof input.node === 'string', 'Story timeline unavailable'); this.snapshot!.story.resolve(input.node); } }
      if (input.scene !== undefined) check(typeof input.scene === 'string' && input.scene.length <= 100, 'Invalid scene');
      if (input.spoilers !== undefined) check(typeof input.spoilers === 'boolean', 'Invalid spoiler setting');
      this.state = state; if (input.node !== undefined) this.node = input.node ?? undefined; if (input.scene !== undefined) this.scene = input.scene; if (input.spoilers !== undefined) this.spoilers = input.spoilers;
      return this.status();
    }
    if (name === 'inspect_context' || name === 'send_message') return this.dialogue(input.text, name === 'inspect_context', signal);
    if (name === 'trigger_interaction') {
      check(typeof input.action === 'string' || typeof input.part === 'string', 'Choose an action or touch part');
      const state = structuredClone(this.state), rules = this.snapshot!.stateRules;
      const reply = input.part ? rules.partInteract(state, input.part) : rules.interact(state, input.action);
      this.state = state; return this.record({ type: 'interaction', reply });
    }
    throw fail('Unknown development tool');
  }

  async close() {
    if (this.closed) return; this.closed = true; this.stopWatching(); this.controller.abort(); await this.queue; this.stopWatching(); this.snapshot?.close(); Files.removeOwned(tmpdir(), this.root);
  }
}

module.exports = { PackageDebugSession, environmentModel, modelConfig };
