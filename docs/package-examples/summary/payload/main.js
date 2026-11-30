import { commands, state } from '@pet/sdk';

export function start() {
  commands.register('example.summary.read', () => state.read('platform'));
}
