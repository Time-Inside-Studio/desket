import type { CharacterResource, PlatformAdapter, RuntimeContext, RuntimeSignal } from '../../shared/core/runtime';

const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

type RolePorts = {
  pack: { manifest: { name: string; characterId: string; packageVersion: string }; read(key: CharacterResource): unknown };
  database: unknown;
  requestBudget: { scope<Result>(owner: string, signal: RuntimeSignal, run: () => Result): Result };
};

function createDesktopPlatform(role?: RolePorts): PlatformAdapter {
  const platform: PlatformAdapter = {
    now: () => Date.now(),
    newId: randomUUID,
    monotonicMs: () => performance.now(),
    schedule(delayMs, run) {
      const timer = setTimeout(run, delayMs);
      return () => clearTimeout(timer);
    },
    createCancellation: () => new AbortController(),
  };
  if (role) {
    const { pack } = role;
    const assertPack = (context: RuntimeContext) => {
      if (pack.manifest.characterId !== context.pack.characterId || pack.manifest.packageVersion !== context.pack.packageVersion) {
        throw Error('identity-mismatch');
      }
    };
    platform.withRequestScope = (instanceId, signal, run) => role.requestBudget.scope(instanceId, signal, run);
    platform.readResource = (key, context) => {
      assertPack(context);
      if (!require('../core-platform-adapter.cjs').characterResources.includes(key)) throw Error('invalid-character-resource');
      return pack.read(key);
    };
    platform.openSessions = context => {
      assertPack(context);
      const { SessionStore } = require('../session-store.cjs');
      return new SessionStore(role.database, { ...context.profile, name: pack.manifest.name }, undefined, platform);
    };
  }
  return Object.freeze(platform);
}

module.exports = { createDesktopPlatform };
