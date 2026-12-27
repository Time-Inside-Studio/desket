const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { createTouchLibraryCore } = require('./core-touch-library.cjs');

function normalizeDialogue(dialogue) {
  return {
    ...dialogue,
    partBank(...args) {
      const bank = dialogue.partBank(...args) || {};
      return {
        ...bank,
        lines: Array.isArray(bank.lines) && bank.lines.length ? bank.lines : [{ text: '……先停一下。' }],
      };
    },
  };
}

function createTouchLibrary({ pack, canon, dialogue, composition, interaction, substates, presets }) {
  if (!pack || typeof pack.read !== 'function' || !['bunji-v1', 'layered-v1'].includes(pack.manifest?.runtime?.adapter)) throw new TypeError('台词库缺少角色包');
  for (const [service, methods] of [[canon, ['companionStory', 'fingerprint', 'validateResponse']], [dialogue, ['partBank']], [composition, ['restricted', 'wearing', 'activeSubstate']], [interaction, ['availableParts', 'canonicalPart']], [substates, ['current', 'list']]]) {
    if (!service || methods.some(key => typeof service[key] !== 'function')) throw new TypeError('台词库缺少显式角色服务');
  }
  if (!presets || typeof presets !== 'object') throw new TypeError('台词库缺少外观预设');
  const core = createTouchLibraryCore({
    manifest: structuredClone(pack.manifest), relationship: structuredClone(pack.read('relationship')),
    art: structuredClone(pack.read('appearance').composition), defaultPresets: structuredClone(presets),
    partLabels: structuredClone(interaction.labels), composition, canon, dialogue: normalizeDialogue(dialogue), interaction, substates,
    edge: require('./edge-events-factory.cjs').createEdgeEvents({ behavior: pack.read('behavior') }),
    hash: value => crypto.createHash('sha256').update(value).digest('hex'),
    createCancellation: () => new AbortController(),
  });
  class TouchLibrary extends core.TouchLibrarySession {
    file?: string;
    constructor(file?: string, { defaultCombo }: { defaultCombo?: string } = {}) {
      super(defaultCombo, next => this.write(next));
      this.file = file;
      this.load();
    }
    load() {
      if (!this.file) return;
      this.restore(backup => {
        const file = backup ? this.file + '.bak' : this.file;
        try {
          if (fs.statSync(file).size > 8 * 1024 * 1024) throw new Error('large library');
          return JSON.parse(fs.readFileSync(file, 'utf8'));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      });
    }
    write(next) {
      if (!this.file) return;
      const text = JSON.stringify(next);
      if (Buffer.byteLength(text) > 8 * 1024 * 1024) throw new Error('large library');
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      for (const target of [this.file, this.file + '.bak']) {
        fs.writeFileSync(target + '.tmp', text, 'utf8');
        fs.renameSync(target + '.tmp', target);
      }
    }
  }
  const { LibraryGenerator, contextFor, edgeContext, edgeId: EDGE_ID, dayOf, validateSettings, defaultSettings,
    batchPrompt, parseBatch, makePlan, dailyLimit: DAILY_LIMIT, promptRevision: PROMPT_REVISION, textId } = core;
  return { TouchLibrary, LibraryGenerator, contextFor, edgeContext, EDGE_ID, dayOf, validateSettings, defaultSettings,
    batchPrompt, parseBatch, makePlan, DAILY_LIMIT, PROMPT_REVISION, textId,
    get catalog() { return structuredClone(core.catalog); }, get labels() { return { ...core.labels }; } };
}
module.exports = { createTouchLibrary };
