const { ProfileLeases } = require('./ownership.cjs');
const { createCoreRuntime } = require('./core-runtime.cjs');
const { createDesktopPlatform } = require('./desktop-adapter.cjs');

function fault(code) { return Object.assign(Error(code), { code }); }

function createInstanceRuntime({ binding, leases, create, timeoutMs = 5000, onChange, diagnostics, platform = createDesktopPlatform() }) {
  if (!(leases instanceof ProfileLeases) || typeof create !== 'function') throw fault('invalid-runtime-options');
  let driver, log;
  let phase = 'starting';
  const runtime = createCoreRuntime({
    binding, registry: leases, platform, timeoutMs,
    create(scope) {
      const { instance, profile, pack } = scope.context;
      log = diagnostics?.child({ instanceId: instance.instanceId, profileId: profile.profileId,
        characterId: pack.characterId, packageVersion: pack.packageVersion });
      log?.event('instance.starting', { module: 'instance', category: 'state', status: 'started', details: { phase } });
      driver = create(scope);
      return driver;
    },
    onChange(view) {
      const fromPhase = phase;
      phase = view.phase;
      log?.event('instance.phase.changed', { module: 'instance', category: 'state',
        details: { fromPhase, toPhase: phase, reason: view.reasonCode, writable: view.writable } });
      onChange?.(view);
    },
    onError(stage, error) {
      log?.event(`instance.${stage}.failed`, { module: stage === 'save' ? 'storage' : 'instance', category: 'error',
        level: 'error', status: 'failed', ...(stage === 'start' ? { details: { phase } } : {}), error });
    },
  });
  function current() {
    if (!runtime.accepting()) throw fault('instance-not-ready');
    return driver;
  }
  return Object.freeze({
    ...runtime,
    show: () => current().show?.(),
    hide: () => current().hide?.(),
    chat: () => current().chat?.(),
    command(name, input) {
      const target = current();
      if (typeof target.command !== 'function') throw fault('command-unavailable');
      return target.command(name, input);
    },
  });
}

module.exports = { createInstanceRuntime };
