import { commands, storage, tasks } from '@pet/sdk';

export function start() {
  tasks.register('example.task.tick', async () => {
    const count = await storage.get('ticks') || 0;
    await storage.set('ticks', count + 1);
  });
  commands.register('example.task.read', async () => ({ count: await storage.get('ticks') || 0 }));
}
