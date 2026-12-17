const path = require('node:path');
const { CharacterPack } = require('../../dist/runtime/character-pack.cjs');
const { createCanon } = require('../../dist/runtime/canon-factory.cjs');
const { createMood } = require('../../dist/runtime/mood-plan-factory.cjs');
const { createAI } = require('../../dist/runtime/ai-factory.cjs');
const { Companion } = require('../../dist/runtime/companion-runtime.cjs');
const { createStateContext } = require('../../dist/runtime/state.cjs');
const { createDaily } = require('../../dist/runtime/daily-factory.cjs');
const { createDialogue } = require('../../dist/runtime/dialogue-factory.cjs');
const { createComposition } = require('../../dist/runtime/composition.js');
const { createInteraction } = require('../../dist/runtime/interaction.js');
const { createTouchDialogue } = require('../../dist/runtime/touch-dialogue-factory.cjs');
const expression = require('../../dist/runtime/expression.js');

const pack = new CharacterPack(path.resolve(__dirname, '../../docs/package-examples/character/payload'));
pack.validate();
const canon = createCanon({ pack });
const interaction = createInteraction({ rules: pack.read('interactionRules') });
const touchDialogue = createTouchDialogue({ pack, interaction });
const createFixtureMood = () => createMood({ pack, canon });

class FixtureCompanion extends Companion {
  constructor(options) {
    super({ mood: createFixtureMood(), ...options });
  }
}

function createFixtureAI(mood = createFixtureMood()) {
  return createAI({ pack, canon, mood, touchDialogue });
}

function createFixtureState() {
  const appearanceRules = pack.read('appearanceRules');
  const composition = createComposition({ rules: appearanceRules, expression });
  const interaction = createInteraction({ rules: pack.read('interactionRules') });
  const dialogue = createDialogue({ pack, canon, composition, interaction });
  const daily = createDaily({ behavior: pack.read('behavior'), canon });
  return createStateContext({
    characterId: pack.manifest.characterId,
    adapter: pack.manifest.runtime.adapter,
    appearance: pack.read('appearance'),
    persona: pack.read('persona'),
    appearanceRules,
    services: { canon, dialogue, daily },
  });
}

module.exports = { Companion: FixtureCompanion, createFixtureAI, createFixtureMood, createFixtureState, pack, canon, interaction, touchDialogue };
