import { interactions } from '@pet/sdk';

export function start() {
  interactions.register('example.interaction.hello', ({ participants }) => ({
    turns: participants.map(({ instanceId }) => ({ instanceId, text: '大家好，很高兴见到你们！' }))
  }));
}
