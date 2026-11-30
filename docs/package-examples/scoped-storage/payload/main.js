import { commands, storage } from '@pet/sdk';

export function start() {
  commands.register('example.scoped.count', async () => {
    const results = [];
    for (const scope of await storage.scopes()) {
      const count = (await storage.scopedGet(scope.handle, 'count') || 0) + 1;
      await storage.scopedSet(scope.handle, 'count', count);
      results.push({ kind: scope.kind, label: scope.label, count });
    }
    return results;
  });
}
