const fs = require('node:fs');
const path = require('node:path');
const Composition = require('./composition.js');
const Expression = require('./expression.js');
const { createRoleState, clamp }: typeof import('../shared/core/role-state') = require('./role-state.cjs');

function createStateContext({ characterId, adapter, appearance, persona, appearanceRules, services = undefined,
  sleepPolicy = undefined, care = undefined, now = Date.now }) {
  if (typeof characterId !== 'string' || !characterId || !appearance?.composition?.poses || typeof persona?.defaultPersona !== 'string' || !appearanceRules?.defaults) {
    throw new TypeError('状态上下文缺少角色资料');
  }
  if (sleepPolicy !== undefined && typeof sleepPolicy !== 'function') throw new TypeError('自动作息策略无效');
  if (services !== undefined) {
    for (const [key, names] of Object.entries({ canon: ['companionStory', 'annotateLocal'], dialogue: ['action', 'context', 'part'], daily: ['reaction'] })) {
      if (!services?.[key] || names.some(name => typeof services[key][name] !== 'function')) throw new TypeError('状态服务无效：' + key);
    }
    if (!services.daily.cooldowns || typeof services.daily.cooldowns !== 'object' || Array.isArray(services.daily.cooldowns)) throw new TypeError('状态服务无效：daily.cooldowns');
  }
  let borrowed = services && { canon: services.canon, dialogue: services.dialogue, daily: services.daily };
  const composition = Composition.createComposition({ rules: appearanceRules, expression: Expression });
  const core = createRoleState({
    characterId, adapter, now, appearance: composition, expressions: Expression.names, art: structuredClone(appearance.composition),
    persona: structuredClone(persona), reset: appearanceRules.resetOutfitOnStart, sleepPolicy, carePolicy: care,
    service(key) {
      borrowed ??= { canon: require('./canon.cjs'), dialogue: require('./dialogue.cjs'), daily: require('./daily.cjs') };
      return borrowed[key];
    },
  });
  // Keep the desktop default in the platform schema, independent of the pinned Core snapshot.
  const edgePeek = require('./platform/settings-schema.cjs').common.edgePeekMode;
  const defaultSettings = () => ({ ...core.defaultSettings(), edgePeekMode: edgePeek.value });
  const rules = {
    ...core,
    defaultSettings,
    validateSettings: (patch, current = defaultSettings()) => core.validateSettings(patch, current),
    defaults(time = now()) {
      const state = core.defaults(time);
      state.settings.edgePeekMode = edgePeek.value;
      return state;
    },
    normalize(value, time = now()) {
      const state = core.normalize(value, time);
      const saved = value?.settings?.edgePeekMode;
      if (typeof saved !== 'string' || !Object.hasOwn(edgePeek.options, saved)) state.settings.edgePeekMode = edgePeek.value;
      return state;
    },
  };
  let disposed = false;
  function load(file, time = now()) {
    function read(location) {
      const raw = JSON.parse(fs.readFileSync(location, 'utf8'));
      if (!raw || !Number.isFinite(raw.hunger) || typeof raw.settings !== 'object') throw Error('invalid state');
      return rules.advance(rules.normalize(raw, time), time, true);
    }
    try { return read(file); }
    catch {
      let state;
      try {
        state = read(file + '.bak');
        Object.defineProperty(state, 'recoveryNotice', { value: '主存档损坏，已恢复最近一次有效备份。', enumerable: false });
      } catch {
        state = rules.defaults(time);
        if (fs.existsSync(file)) Object.defineProperty(state, 'recoveryNotice', { value: '存档与备份无法读取，已暂用初始状态；损坏文件已另存保留。', enumerable: false });
      }
      if (fs.existsSync(file)) try { fs.copyFileSync(file, file + '.corrupt-' + time, fs.constants.COPYFILE_EXCL); } catch {}
      return state;
    }
  }
  const methods = { ...rules, load, save: (...args) => module.exports.save(...args) };
  return {
    ...Object.fromEntries(Object.entries(methods).map(([key, method]) => [key, (...args) => {
      if (disposed) throw Error('状态上下文已释放');
      return Reflect.apply(method, undefined, args);
    }])),
    clamp,
    dispose() { if (!disposed) { disposed = true; composition.dispose(); } },
  };
}

function save(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(state, null, 2), 'utf8');
  try {
    const previous = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Number.isFinite(state.hunger) || Number.isFinite(previous?.hunger) && previous.settings && typeof previous.settings === 'object') fs.copyFileSync(file, file + '.bak');
  } catch {}
  fs.renameSync(file + '.tmp', file);
}

let legacy;
function current() {
  if (!legacy) {
    const pack = require('./character-pack.cjs').active();
    legacy = createStateContext({ characterId: pack.manifest.characterId, adapter: pack.manifest.runtime.adapter,
      appearance: pack.read('appearance'), persona: pack.read('persona'), appearanceRules: pack.read('appearanceRules') });
  }
  return legacy;
}
module.exports = { createStateContext, save, clamp };
for (const key of ['defaults', 'normalize', 'validateSettings', 'startSession', 'sleeping', 'advance', 'interact', 'partInteract', 'load']) {
  module.exports[key] = (...args) => current()[key](...args);
}
