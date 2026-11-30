// @ts-nocheck — Existing JavaScript contracts need explicit types.
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('the compiled appearance module can reach the shared wardrobe parser from its nested output', () => {
  const { wardrobeRequest } = require('../dist/runtime/appearance-requests.cjs');
  const appearanceContext = { characterName: '示例角色', otherNames: ['示例角色B'], wardrobeOutfits: { work: '工作服' } };
  assert.deepEqual(wardrobeRequest({ text: '请换上工服', appearanceContext }), {
    kind: 'outfit',
    outfit: 'work',
    name: '工作服',
  });
  assert.equal(wardrobeRequest({ text: '请让示例角色B换上工服', appearanceContext }), null);
});

test('compiled capabilities and transitions use the provided role mappings', () => {
  const { createCapabilities } = require('../dist/runtime/appearance-capabilities.cjs');
  const { createTransitions } = require('../dist/runtime/appearance-transition.cjs');
  const manifest = {
    composition: {
      poses: { standing: { bodies: { work: { default: 'work' }, casual: { default: 'casual' } } } },
      assets: { work: { file: 'work.png' }, casual: { file: 'casual.png' } },
    },
  };
  const rules = {
    transitions: { holdMs: 100, categories: { work: 'trousers', casual: 'trousers' } },
    clothingFamilies: { work: { trousers: 'shared' }, casual: { trousers: 'shared' } },
  };
  const from = { outfit: 'work', pose: 'standing', shoes: false, adultMode: true };
  const to = { ...from, outfit: 'casual' };
  const full = { id: 'original', available: true, traits: { wear: 'full', shoes: false } };
  const intermediate = {
    id: 'shirtless',
    automatic: true,
    traits: {
      wear: 'shirtless', shoes: false, arousal: 'normal', surface: 'dry',
      opening: 'closed', stain: 'none', phase: 'none', faceSweat: false, accessories: [],
    },
  };
  const composition = { wearing: () => 'full', restricted: () => false };
  const substates = { current: () => full, available: () => [intermediate], preflight: () => true };
  const capabilities = createCapabilities({
    pack: {
      read: (key) => key === 'appearance' ? manifest : rules,
      file: (name) => { if (name !== 'work.png') throw Error('missing fixture asset'); },
    },
    composition,
    substates,
  });
  assert.equal(capabilities.check(from).status, 'executable');
  assert.equal(capabilities.check(to).reason, 'missing-asset');

  const { route } = createTransitions({ manifest, rules, composition, substates });
  const result = route(from, to, {});
  assert.equal(result.holdMs, 100);
  assert.equal(result.stages[0].substate, 'shirtless');
  assert.deepEqual(result.stages[0].settings.outfitSubstates, { work: { standing: 'shirtless' } });
  assert.equal(from.outfitSubstates, undefined);
  assert.equal(to.outfitSubstates, undefined);
});
