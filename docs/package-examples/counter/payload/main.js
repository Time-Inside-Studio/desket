import { commands, storage } from '@pet/sdk';

export function start() {
  commands.register('example.counter.next', async () => {
    const count = (await storage.get('count') || 0) + 1;
    await storage.set('count', count);
    return { count };
  });
}
