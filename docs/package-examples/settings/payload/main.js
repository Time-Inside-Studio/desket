import { commands, settings } from '@pet/sdk';

export function start() {
  commands.register('example.settings.read', () => settings.get());
}
