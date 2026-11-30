import { commands, services } from '@pet/sdk';

export function start() {
  commands.register('example.transform-client.run', () => services.call('example.transform.upper', { text: 'hello' }));
}
