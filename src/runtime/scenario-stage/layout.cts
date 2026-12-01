'use strict';

const rainyRoom = Object.freeze({
  seats: Object.freeze(['bunji', 'tojiro', 'kumade', 'kitanomon', 'sasakichi'].map((id) => `example-work.${id}`)),
  beatsPerRound: 3,
});

export function scenarioLayout(id: string | undefined) {
  return id === 'break' ? rainyRoom : null;
}

export function scenarioCapacity(id: string | undefined, ids: string[]) {
  const layout = scenarioLayout(id);
  return layout && ids.every((item) => layout.seats.includes(item)) ? layout.seats.length : 3;
}
