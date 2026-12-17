const { createDialogueTurn } = require('../core-dialogue-turn.cjs');
const { prepare } = require('../model-routes.cjs');

function bindTurn(owner) {
  return createDialogueTurn({
    now: Date.now,
    combine: (first, second) => AbortSignal.any([first, second]),
    decode: value => (owner.characterState || require('../character-state.cjs')).decode(value),
    visualRequest: text => (owner.substates || require('../substate-catalog.cjs')).visualRequest(text),
    warning: require('../reply-text.cjs').warning,
    plan: (config, ...args) => owner.moodRoutes.planMood(config, owner.secrets.get('presentation'), ...args),
    presentation: (config, ...args) => owner.moodRoutes.presentation(config, owner.secrets.get('presentation'), ...args),
    prepareRoute: prepare,
  });
}

module.exports = {
  planTurn(...args) { return bindTurn(this).planTurn.apply(this, args); },
  generateScopedTurn(...args) { return bindTurn(this).generateScopedTurn.apply(this, args); },
  analyze(...args) { return bindTurn(this).analyze.apply(this, args); },
  command(owner, ...args) { return bindTurn(owner).command(owner, ...args); },
};
