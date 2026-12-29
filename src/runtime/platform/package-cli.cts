const path = require('node:path');
const Project = require('./package-project.cjs');
const Archive = require('./package-archive.cjs');
const Files = require('./package-files.cjs');
const Contract = require('./package-contract.cjs');
const Collection = require('./collection-package.cjs');
const { CharacterPack } = require('../character-pack.cjs');
const { createStaticPack } = require('../character-pack-template.cjs');
const { faceMappings } = require('../composition.js');

type Options = Record<string, string>;
const commands = {
  guide: '',
  fetch: '--url=GITHUB_URL --sha256=HEX --output=FILE [--proxies=auto|direct|PREFIX,PREFIX --proxy-first=true|false]',
  'init-character': '--directory=DIR --id=ID --name=NAME --image=PNG [--collection=ID] [--publisher-id=ID]',
  'init-collection': '--directory=DIR --id=ID --name=NAME --members=ID,ID [--publisher-id=ID]',
  unpack: '--archive=FILE --directory=DIR [--publisher=PUBLIC_JSON]',
  check: '--project=FILE',
  'check-pair': '--character=PROJECT_JSON --collection=PROJECT_JSON [--node=ID] [--query=TEXT]',
  'check-appearance': '--directory=DIR',
  'sample-appearance': '--directory=DIR [--pose=ID] [--outfit=ID] [--preset=ID] [--time=MS] [--action=ID]',
  plan: '--project=FILE',
  pack: '--project=FILE --output=FILE.petpkg [--preset=balanced|lossless|original] [--key=PRIVATE_FILE --key-id=ID [--key-unlock=FILE]]',
  verify: '--archive=FILE [--publisher=PUBLIC_JSON] [--source=UPDATE_JSON]',
  deliver: '--archive=FILE --directory=DIR [--publisher=PUBLIC_JSON] [--source=UPDATE_JSON]',
  scan: '--directory=DIR [--publisher=PUBLIC_JSON] [--source=UPDATE_JSON]',
  test: '--project=FILE [--permissions=LIST --targets=LIST --storage-targets=LIST --dependencies=JSON --command=ID --task=ID --interaction=ID --participants=JSON --args=JSON]',
  debug: '--project=FILE --call=TOOL [--collection=FILE --peers=JSON --args=JSON --context=JSON]',
  'debug-mcp': '[--project=FILE --collection=FILE --peers=JSON --endpoint=URL]',
  'debug-replay': '--project=FILE --suite=FILE [--collection=FILE --peers=JSON --baseline=FILE]',
};

function parseOptions(command: string, args: string[]): Options {
  Contract.need(Object.hasOwn(commands, command), 'pkg-cli-arguments');
  const usage = commands[command] as string;
  const options: Options = Object.create(null);
  for (const arg of args) {
    const match = /^--([a-z0-9-]+)=(.+)$/s.exec(arg);
    Contract.need(match && !options[match[1]] && usage.includes(`--${match[1]}=`), 'pkg-cli-arguments');
    options[match[1]] = match[2];
  }
  for (const match of usage.split('[')[0].matchAll(/--([a-z0-9-]+)=/g)) {
    Contract.need(options[match[1]], 'pkg-cli-arguments', { option: match[1] });
  }
  Contract.need(Boolean(options.key) === Boolean(options['key-id']), 'pkg-cli-arguments');
  Contract.need(!options['key-unlock'] || options.key, 'pkg-cli-arguments', { option: 'key-unlock' });
  return options;
}

function authorGuide(translate = (selector, values) => require('./native-dialog-i18n.cjs').text('zh-CN', selector, values)) {
  const root = path.resolve(__dirname, '../../..');
  const skill = path.join(root, 'docs/package-skills/desket-guide/SKILL.md');
  const binary = process.platform === 'win32' ? 'runtime.exe' : 'runtime';
  const candidates = [path.join(root, binary)];
  if (process.platform === 'darwin' && path.basename(root) === 'Resources') {
    candidates.push(path.resolve(root, '../MacOS', binary));
  }
  const runtime = candidates.find(candidate => Files.fs.existsSync(candidate));
  const cli = runtime ? [runtime, 'package'] : ['bun', path.join(root, 'tools/manage-packages.cts')];
  Files.safe(skill);
  Files.safe(cli[0] === 'bun' ? cli[1] : runtime);
  const prompt = translate($ => $['native-package-agent-prompt'], { skill, cli: JSON.stringify(cli) });
  return { skill, cli, prompt };
}

function loadCharacter(source: string, manifest) {
  Contract.need(manifest.contentManifest === 'payload/character-pack.json', 'pkg-character-entrypoint');
  const pack = new CharacterPack(source);
  pack.validate();
  Contract.need(pack.manifest.characterId === manifest.packageId && pack.manifest.packageVersion === manifest.version,
    'pkg-content-identity');
  return pack;
}

function inspectContent(source: string, manifest, index) {
  if (manifest.packageType === 'collection') {
    const loaded = Collection.loadPayload(source, manifest.contentManifest, index);
    return { collectionId: loaded.manifest.collectionId, members: loaded.manifest.members.map(member => member.characterId),
      entries: Object.keys(loaded.manifest.entrypoints), scenes: loaded.scenes?.map(scene => scene.id) || [] };
  }
  if (manifest.packageType !== 'character') return;
  const pack = loadCharacter(source, manifest);
  const states = [];
  const { poses } = pack.read('appearance').composition;
  for (const [pose, info] of Object.entries<any>(poses)) {
    for (const outfit of Object.keys(info.bodies)) {
      const optionalMissing = [];
      if (!info.back && !pose.startsWith('back-')) {
        const { eyes, mouths } = faceMappings(info, outfit);
        for (const key of ['neutral', 'blink', 'sleep']) if (!eyes[key]) optionalMissing.push('eyes-' + key);
        for (const family of ['neutral', 'eat']) {
          for (let frame = 0; frame < 3; frame++) if (!mouths[family]?.[frame]) optionalMissing.push(`${family}-${frame}`);
        }
      }
      states.push({ pose, outfit, optionalMissing });
    }
  }
  return { collectionId: pack.manifest.presentation.collectionId, scenes: pack.scenes().map(scene => scene.id), states };
}

async function planProject(project) {
  Contract.need(Contract.LIMITS[project.manifest?.packageType]?.file, 'pkg-manifest');
  const result = await Project.check(project);
  for (const key of ['entrypoint', 'contentManifest']) {
    const entry = result.manifest[key];
    if (entry) Contract.need(result.index.some(row => row.path === entry), 'pkg-entrypoint-missing');
  }
  return result;
}

async function check(project) {
  const result = await planProject(project);
  return { ...result, content: inspectContent(project.source, result.manifest, result.index) };
}

async function checkPair(options: Options) {
  Contract.need(!options.query || options.node, 'pkg-cli-arguments', { option: 'node' });
  const actor = Project.project(options.character);
  const group = Project.project(options.collection);
  Contract.need(actor.manifest.packageType === 'character' && group.manifest.packageType === 'collection',
    'pkg-project', { message: 'Expected character and collection projects' });
  const character = loadCharacter(actor.source, (await planProject(actor)).manifest);
  const plan = await planProject(group);
  const { manifest, documents } = Collection.loadPayload(group.source, plan.manifest.contentManifest, plan.index);
  const { characterId, presentation, entrypoints } = character.manifest;
  const member = manifest.members.find(item => item.characterId === characterId);
  Contract.need(member && presentation.collectionId === manifest.collectionId, 'pkg-content-identity',
    { message: 'Check collection.members and character.presentation.collectionId' });
  const result = { characterId, collectionId: manifest.collectionId, worldbookEntries: documents.worldbook?.entries.length ?? 0 };
  if (!entrypoints.storyStates) {
    Contract.need(!options.node, 'pkg-entrypoint-missing', { message: 'character.entrypoints.storyStates' });
    return { ...result, story: false };
  }
  const card = character.read('storyStates');
  Contract.need(documents.timeline?.format === 'desket-story-timeline', 'pkg-entrypoint-missing', { message: 'collection.entrypoints.timeline' });
  Contract.need(!member.entityId || member.entityId === card.entityId, 'pkg-content-identity', { message: 'member.entityId' });
  const story = require('../core-story-timeline.cjs').compileTimeline(documents.timeline).bind(card, characterId);
  if (options.node) return { ...result, story: true, node: options.node, ...story.resolve(options.node, options.query) };
  return { ...result, story: true, choices: story.choices };
}

function verification(options: Options) {
  const trustedKeys = new Map();
  if (options.publisher) {
    const key = Project.publicKey(options.publisher);
    trustedKeys.set(key.keyId, key);
  }
  return { trustedKeys, ...(options.source ? { source: Contract.parse(Files.read(options.source)) } : {}) };
}

async function initialize(command: string, options: Options) {
  const root = path.resolve(options.directory);
  const source = path.join(root, 'payload');
  const project = path.join(root, 'project.json');
  Files.directory(path.dirname(root));
  Contract.need(!Files.fs.existsSync(root), 'pkg-output-exists');
  Files.fs.mkdirSync(root);
  try {
    let manifest;
    if (command === 'unpack') {
      const stage = path.join(root, 'verified');
      const result = await Archive.extract(path.resolve(options.archive), stage, verification(options));
      Contract.need(result.manifest.packageType !== 'engine-update', 'pkg-project');
      const { fileIndex: _index, ...author } = result.manifest;
      manifest = author;
      Files.fs.renameSync(path.join(stage, 'payload'), source);
      Files.removeOwned(root, stage);
    } else {
      const { id, name } = options;
      const character = command === 'init-character';
      const packageType = character ? 'character' : 'collection';
      manifest = { packageType, contentKind: packageType, packageId: id, publisherId: options['publisher-id'] || 'local.content',
        name, version: '1.0.0', license: 'All rights reserved', host: '*', dependencies: [],
        contentManifest: character ? 'payload/character-pack.json' : 'payload/collection.json' };
      if (character) {
        const data = Files.read(path.resolve(options.image), Contract.LIMITS.character.file);
        createStaticPack({ root: source, data, name, characterId: id, collectionId: options.collection });
      } else {
        const members = options.members.split(',').map(characterId => ({ characterId: characterId.trim() }));
        const collection = Collection.validate({ format: Collection.FORMAT, version: Collection.VERSION, collectionId: id,
          name, members, entrypoints: { relations: 'payload/relations.json' } });
        Files.directory(source);
        Files.writeNew(path.join(source, 'collection.json'), Contract.bytes(collection));
        Files.writeNew(path.join(source, 'relations.json'), Contract.bytes({ collectionId: id, nodes: [], edges: [] }));
      }
    }
    const result = await check({ source, manifest });
    Files.writeNew(project, Buffer.from(JSON.stringify({ format: 'pet-package-manager-project', version: 1, source: 'payload', manifest }, null, 2) + '\n'));
    return { project, packageId: manifest.packageId, version: manifest.version, content: result.content };
  } catch (error) {
    Files.removeOwned(path.dirname(root), root);
    throw error;
  }
}

async function run(args: string[]) {
  const [command, ...rest] = args;
  if (!command || command === 'help' || command === '--help') return { usage: 'runtime package <command> [--option=value]', commands };
  const options = parseOptions(command, rest);
  if (command === 'debug' || command === 'debug-replay') {
    const { PackageDebugSession, environmentModel } = require('./package-debug.cjs');
    const session = new PackageDebugSession(environmentModel());
    try {
      await session.call('open_project', { character: options.project, collection: options.collection, peers: options.peers ? JSON.parse(options.peers) : undefined });
      if (command === 'debug-replay') return await session.call('replay', { suite: Contract.parse(Files.read(options.suite, 1024 * 1024)), baseline: options.baseline ? Contract.parse(Files.read(options.baseline, 4 * 1024 * 1024)) : undefined });
      if (options.context) await session.call('set_context', JSON.parse(options.context));
      return await session.call(options.call, options.args ? JSON.parse(options.args) : {});
    } finally { await session.close(); }
  }
  if (command === 'guide') return authorGuide();
  if (command === 'fetch') return require('./github-download.cjs').fetchFile(options);
  if (command === 'check-pair') return checkPair(options);
  if (command.startsWith('init-') || command === 'unpack') return initialize(command, options);
  if (command === 'check-appearance' || command === 'sample-appearance') {
    const { manifest, model } = require('../character-appearance.cjs').readAppearanceSource(options.directory);
    if (command === 'check-appearance') return { characterId: manifest.characterId, formatVersion: manifest.formatVersion,
      poses: Object.keys(model.poses), outfits: Object.keys(model.outfits), clips: Object.keys(model.clips ?? {}) };
    const time = options.time ?? '0';
    const elapsed = Number(time);
    Contract.need(/^\d+$/.test(time) && Number.isSafeInteger(elapsed), 'pkg-cli-arguments', { option: 'time' });
    for (const [key, map] of [['pose', model.poses], ['outfit', model.outfits], ['preset', model.presets], ['action', model.clips]] as const) {
      if (options[key]) Contract.need(map && Object.hasOwn(map, options[key]), 'pkg-cli-arguments', { option: key });
    }
    const { resolveAppearance, evaluateFrame } = require('../appearance-frame.cjs');
    const selected = resolveAppearance(model, { pose: options.pose, outfit: options.outfit, preset: options.preset });
    return evaluateFrame(selected, { elapsed, action: options.action ? { clip: options.action, elapsed } : undefined });
  }
  if (command === 'check' || command === 'plan') return check(Project.project(options.project));
  if (command === 'pack') {
    const project = Project.project(options.project);
    Contract.need(Contract.LIMITS[project.manifest?.packageType]?.file, 'pkg-manifest');
    return Project.pack(project, {
      output: options.output, preset: options.preset, validateContent: inspectContent,
      keyFile: options.key, keyId: options['key-id'], keyUnlockFile: options['key-unlock'],
    });
  }
  if (command === 'test') {
    const parse = (key: string, fallback: unknown) => options[key] ? Contract.parse(Buffer.from(options[key])) : fallback;
    return require('./package-sdk-test.cjs').run({ projectFile: options.project, permissions: options.permissions?.split(',') || [],
      targets: options.targets?.split(',') || [], storageTargets: options['storage-targets']?.split(',') || [],
      dependencies: parse('dependencies', []), command: options.command, task: options.task, interaction: options.interaction,
      participants: parse('participants', undefined), args: parse('args', {}) });
  }
  const verify = verification(options);
  if (command === 'scan') return require('./package-delivery.cjs').scan(options.directory, verify);
  if (command === 'deliver') return require('./package-delivery.cjs').deliver({ archive: options.archive, directory: options.directory, ...verify });
  const { manifest, contentHash, archiveHash, trust, files, bytes } = await Archive.verify(path.resolve(options.archive), verify);
  return { manifest, contentHash, archiveHash, trust, files, bytes };
}

async function main(args: string[]) {
  try {
    if (args[0] === 'debug-mcp') {
      const options = parseOptions('debug-mcp', args.slice(1));
      const { serveMcp, bridgeClient } = require('./package-debug-mcp.cjs');
      if (options.endpoint) {
        Contract.need(!options.project && !options.collection && !options.peers, 'pkg-cli-arguments');
        await serveMcp(bridgeClient(options.endpoint, process.env.DESKET_DEBUG_TOKEN), true);
      } else {
        const { PackageDebugSession, environmentModel } = require('./package-debug.cjs');
        const session = new PackageDebugSession(environmentModel());
        try {
          if (options.project) await session.call('open_project', { character: options.project, collection: options.collection, peers: options.peers ? JSON.parse(options.peers) : undefined });
          await serveMcp(session.call.bind(session));
        } finally { await session.close(); }
      }
      return 0;
    }
    const result = await run(args);
    await new Promise<void>(resolve => process.stdout.write(JSON.stringify(result, null, 2) + '\n', () => resolve()));
    return args[0] === 'debug-replay' && result.passed === false ? 1 : 0;
  } catch (error) {
    const code = /^pkg-[a-z0-9-]+$/.test(error.code || '') ? error.code : 'pkg-command-failed';
    const detail = error.details?.option || error.details?.message;
    const message = code === 'pkg-command-failed' && !error.code ? error.message : detail;
    await new Promise<void>(resolve => process.stderr.write(JSON.stringify({ code, message }) + '\n', () => resolve()));
    return 1;
  }
}

module.exports = { run, main, authorGuide };
