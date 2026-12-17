const { createCanon } = require('../../dist/runtime/canon-factory.cjs');
const { createTouchLibrary } = require('../../dist/runtime/touch-library-factory.cjs');
const { createTouchDialogue } = require('../../dist/runtime/touch-dialogue-factory.cjs');
const { createSubstateCatalog } = require('../../dist/runtime/substate-catalog-factory.cjs');
const { createComposition } = require('../../dist/runtime/composition.js');
const { createInteraction } = require('../../dist/runtime/interaction.js');
const { createStateContext } = require('../../dist/runtime/state.cjs');

const poseNames = { standing: '站立', sitting: '坐姿', 'back-standing': '背面站立', 'back-sitting': '背面坐姿' };
const outfitNames = { work: '工作服', casual: '便装', suit: '礼服', towel: '毛巾', matsuri: '节庆服装', zenra: '受限服装' };
const rules = { defaults: { outfit: 'work', pose: 'standing', headwear: 'helmet' }, poseNames, outfitNames, headNames: { none: '无', helmet: '安全帽', towel: '头巾（毛巾）', eyemask: '眼罩' }, headwearOutfits: { helmet: ['work'] }, waistNames: { none: '无' }, restrictedOutfits: ['zenra'] };
const pose = id => ({ width: 40, height: 80, back: id.startsWith('back-'), bodies: Object.fromEntries(Object.keys(outfitNames).filter(outfit => outfit !== 'suit' || !id.startsWith('back-')).map(outfit => [outfit, { default: 'body' }])), headwear: { helmet: 'helmet', towel: 'head-towel', eyemask: 'eyemask' }, waist: {}, eyes: {}, mouths: {}, expressionEyes: {}, expressionMouths: {}, runtimeEyes: {}, runtimeMouths: { neutral: [] }, runtimeEffects: {} });
const appearance = { composition: { version: 1, assets: Object.fromEntries(['body', 'helmet', 'head-towel', 'eyemask'].map(id => [id, { file: id + '.png' }])), poses: Object.fromEntries(Object.keys(poseNames).map(id => [id, pose(id)])) } };
const front = ['ears', 'crown', 'nose', 'face', 'torso', 'arms', 'legs', 'tail', 'hands', 'shoulders', 'stomach', 'chest', 'feet'];
const back = ['ears', 'occiput', 'back', 'arms', 'legs', 'tail'];
const labels = Object.fromEntries([...new Set([...front, ...back])].map(id => [id, id]));
labels.crown = '头顶';
const regions = Object.fromEntries(Object.keys(poseNames).map(id => [id, (id.startsWith('back-') ? back : front).map(part => [part, [[0, 0], [1, 0], [1, 1]]])]));
const interaction = createInteraction({ rules: { labels, regions, fallbackParts: {}, backOnly: ['occiput', 'back'] } });
const composition = createComposition({ rules });
const profile = { identity: { name: '样例伙伴', subjectIds: ['sample.self'], summary: '合成角色资料。' }, sampleSourceIds: [], styleRules: [], catchphrases: [], relationships: [], worldview: [] };
const facts = { facts: [
  { id: 'age', subject: 'sample.self', topic: 'age', text: '样例伙伴三十岁。', value: 30, precision: 'exact', evidenceKind: 'explicit', sourceIds: ['age-source'] },
  { id: 'tenure', subject: 'sample.self', topic: 'tenure', text: '样例伙伴工龄十四年。', value: 14, precision: 'exact', evidenceKind: 'explicit', sourceIds: ['tenure-source'] },
], evidence: { 'age-source': { zhHans: '合成年龄资料。' }, 'tenure-source': { zhHans: '合成工龄资料。' } } };
const relationship = { id: 'post-route-cohabiting', label: '恋人 · 同居中', instruction: '按已确认的相处设定回应。', sceneInstruction: '', branch: 'none', groups: [] };
const data = { profile, facts, relationship, appearance, appearanceRules: rules, behavior: {}, dialogue: { lines: [] }, canonRules: { outfitScene: {}, sceneTerms: {}, gates: {}, groupGates: {} }, persona: { roleInstruction: '样例伙伴。' } };
const manifest = { name: '样例伙伴', characterId: 'test.touch', identity: { actor: 'sample' }, runtime: { adapter: 'bunji-v1' } };
const pack = { manifest, read: key => data[key], catalog: () => ({ assets: [{ id: 'body', source: 'body.png', category: 'body' }] }), file: file => file };
const canon = createCanon({ pack: { ...pack, manifest: { ...manifest, runtime: { adapter: 'layered-v1' } } } });
const substates = createSubstateCatalog({ pack, composition });
const dialogue = {
  partBank: (_stats, part) => ({ lines: [{ text: '样例回应：' + part }] }),
  action: () => ({ text: '样例行动。' }),
  context: () => ({ text: '样例回应。' }),
  part: (_stats, part) => { if (!Object.hasOwn(labels, part)) throw Error('未知点击部位'); return { part, text: '样例触摸回应。' }; },
};
const library = createTouchLibrary({ pack, canon, composition, interaction, substates, dialogue, presets: { entries: {}, substates: {} } });
const touchDialogue = createTouchDialogue({ pack, interaction });
const state = createStateContext({ characterId: manifest.characterId, adapter: manifest.runtime.adapter, appearance, appearanceRules: rules, persona: { defaultPersona: '合成角色。' }, services: { canon, dialogue, daily: { reaction: () => ({ text: '样例回应。' }), cooldowns: {} } } });

module.exports = { library, state, interaction, dialogue, touchDialogue, composition, appearance, rules };
