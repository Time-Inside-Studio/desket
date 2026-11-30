'use strict';

const rainyRoom = Object.freeze({
  seats:Object.freeze(['bunji', 'tojiro', 'kumade', 'kitanomon', 'sasakichi'].map(id => `example-work.${id}`)),
  beatsPerRound:3,
});

function scenarioLayout(id) {
  return id === 'break' ? rainyRoom : null;
}

function scenarioCapacity(id, ids) {
  const layout = scenarioLayout(id);
  return layout && ids.every(id => layout.seats.includes(id)) ? layout.seats.length : 3;
}

module.exports = {scenarioLayout, scenarioCapacity};
