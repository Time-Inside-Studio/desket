const { app, BrowserWindow, ipcMain, safeStorage, protocol, globalShortcut, powerMonitor } = require('desket-host');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.join(__dirname, '../..');
function startApplication() {
  return (async () => {
    const DesktopVisibility = require('./desktop-visibility.cjs');
    DesktopVisibility.configureRendering(app);
    const DevelopmentPaths = require('./development-paths.cjs');
    DevelopmentPaths.configure(app, ROOT);
    app.setPath('userData', path.join(app.getPath('appData'), DevelopmentPaths.APP_NAME));
    const globalDir = app.getPath('userData');
    const trustAuthority = require('./platform/trust-authority.cjs');
    await trustAuthority.refresh(globalDir);
    const systemLog = Reflect.get(globalThis, Symbol.for('desket.diagnostics'));
    // Route ordinary duplicate entries before trying to acquire the profile writer.
    // A launcher activation probe must never start an unsupervised replacement host.
    if (!app.requestSingleInstanceLock()) {
      app.quit();
      return;
    }
    if (process.argv.includes('--activate-existing')) {
      app.exit(1);
      return;
    }
    // This process retains the profile writer through shutdown and late callbacks;
    // the OS releases it on process death. It precedes all persistent repositories.
    require('./platform/profile-writer.cjs').ordinary(app);

    protocol.registerSchemesAsPrivileged([
      {
        scheme: 'desket-asset',
        privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
      },
      { scheme: 'petstory', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
    ]);
    if (!app.isPackaged && process.argv.includes('--frontend-dev')) {
      try {
        await require(path.join(ROOT, 'tools/dev-frontend.cts')).startFrontendDev(app, ROOT);
      } catch (error) {
        console.error(error);
        app.exit(1);
        return;
      }
    }

    let platformPlugins = null;
    const { library: characterLibrary, content: platformContent } =
      require('./platform/library-service.cjs').createLibraryHandles(() =>
        platformPlugins?.get('library.service', 'library'),
      );
    const profiles = new (require('./platform/profile-repository.cjs').ProfileRepository)(globalDir);
    const platformWorldId = crypto.randomUUID();
    const profileLeases = new (require('./platform/ownership.cjs').ProfileLeases)();
    const requestBudget = require('./platform/request-budget.cjs').createRequestBudget({
      onChange: () => platformHost?.changed(),
    });
    const platformSettings = new (require('./platform/settings-repository.cjs').SettingsRepository)(globalDir, {
      library: characterLibrary,
      safeStorage,
      profiles,
    });
    const initialSettings = platformSettings.core().data;
    const general = require('./platform/general-settings.cjs').read(platformSettings, initialSettings);
    if (general.silentMode === 'off') app.preloadManagementWindow();
    const runtimeServices = require('./platform/runtime-services.cjs').createRuntimeServices({
      app,
      ipcMain,
      globalShortcut,
      initialShortcuts: platformSettings.shortcutBindings(initialSettings),
      onFocus: (id) => {
        const live = platformSettings?.liveRoles.get(id);
        if (live) platformSettings.live = live;
        platformHost?.focus(id);
      },
      onChange: () => platformHost?.changed(),
      onVisibilityFailure: (result) => platformHost?.visibilityFailure(result),
      diagnostics: systemLog,
    });
    let platformHost;
    const worldCoordinator = require('./platform/world-coordinator.cjs').createWorldCoordinator({
      onChange: () => platformHost?.changed(),
      audio: (id) => runtimeServices.reserveAudio(id),
      quiet: () => runtimeServices.quiet(),
    });
    const speechLayerRefreshers = new Set<() => void>();
    const refreshSpeechLayers = () => {
      for (const refresh of speechLayerRefreshers) refresh();
    };
    const powerReady = require('./platform/world-power.cjs').bindWorldPower(app, powerMonitor, worldCoordinator);
    const applicationData = require('./platform/application-data.cjs').createApplicationData({
      root: globalDir,
      hostVersion: app.getVersion(),
      settings: platformSettings,
      worldId: platformWorldId,
      empty: true,
      diagnostics: systemLog,
      publisherSource: trustAuthority,
    });
    const { packageService } = applicationData;
    platformPlugins = require('./platform/builtin-plugins.cjs').createBuiltinPlugins({
      applicationRoot: ROOT,
      profileRoot: globalDir,
      settings: platformSettings,
      packageService,
      BrowserWindow,
      launch: startCharacter,
    });
    platformSettings.content = platformContent;
    platformSettings.series = new (require('./platform/series-index.cjs').SeriesIndex)({
      settings: platformSettings,
      library: characterLibrary,
      content: platformContent,
    });
    const route = (purpose) => {
      try {
        const capability =
          purpose === 'chat' ? ['character.dialogue', 'dialogue'] : ['character.presentation', 'presentation'];
        if (!platformPlugins.get(...capability)) return null;
        const value = platformSettings.resolveApi(purpose);
        return value.enabled && value.baseUrl && value.model ? value : null;
      } catch {
        return null;
      }
    };
    const resolveProfiles =
      require('./platform/generic-interaction/profile-worker-client.cjs').resolveProfilesOffThread;
    const getPackageGeneration = () => {
      if (!platformPlugins.get('library.service', 'library')) throw Error('角色库不可用');
      return packageService.registry.load().generation;
    };
    const installed = require('./platform/generic-interaction/production-install.cjs').installProductionInteractions({
      world: worldCoordinator,
      settings: platformSettings,
      library: characterLibrary,
      budget: requestBudget,
      config: () => route('presentation'),
      chatConfig: () => route('chat'),
      resolveProfiles,
      getPackageGeneration,
    });
    app.once('will-quit', () => installed.close());
    const multiChatReady = new Promise<void>((resolve, reject) =>
      setImmediate(() => {
        try {
          if (platformHost?.controller)
            require('./shared-chat/host.cjs').attach({
              app,
              host: platformHost,
              library: characterLibrary,
              content: platformContent,
              settings: platformSettings,
              plugins: platformPlugins,
              world: worldCoordinator,
              profiles,
              leases: profileLeases,
              worldId: platformWorldId,
              budget: requestBudget,
              root: globalDir,
              ROOT,
              runtimeServices,
            });
          resolve();
        } catch (error) {
          reject(error);
        }
      }),
    );
    platformHost = require('./platform-shell.cjs')({
      app,
      characterLibrary,
      settings: platformSettings,
      plugins: platformPlugins,
      content: platformContent,
      packageService,
      applicationData,
      launch: (selection) => platformPlugins.launch(selection),
      launchChat: (selection) => startCharacter({ ...selection, textOnly: true }),
      singleInstanceOwned: true,
      ROOT,
      runtimeServices,
      requestBudget,
      worldCoordinator,
      diagnostics: systemLog,
      startupTasks: [powerReady, multiChatReady],
    });
    function startCharacter(selection) {
      const initialPack = selection
        ? characterLibrary.resolve(selection.characterId, selection.version)
        : characterLibrary.selected();
      const profileBinding =
        profiles && initialPack
          ? profiles.bindPrimary(
              {
                schemaVersion: 1,
                characterId: initialPack.manifest.characterId,
                packageVersion: initialPack.manifest.packageVersion,
              },
              { worldId: platformWorldId, ...(selection?.instanceId ? { instanceId: selection.instanceId } : {}) },
            )
          : null;

      const { createLegacyHost, createRuntimeResources } = require('./platform/legacy-host.cjs');
      return createLegacyHost({
        binding: profileBinding.binding,
        platform: require('./platform/desktop-adapter.cjs').createDesktopPlatform({
          pack: initialPack, database: packageService.database, requestBudget,
        }),
        leases: profileLeases,
        multi: true,
        onChange: () => platformHost?.changed(),
        diagnostics: systemLog?.child({
          instanceId: selection?.instanceId,
          characterId: selection?.characterId,
          packageVersion: selection?.version,
        }),
        create: (scope) => {
          const owned = createRuntimeResources(scope);
          return require('./role-runtime.cjs').createRoleRuntime({
            initialPack,
            profileBinding,
            lifecycle: scope,
            owned,
            selection,
            systemLog,
            runtimeServices,
            requestBudget,
            characterLibrary,
            platformSettings,
            platformContent,
            packageService,
            refreshSpeechLayers,
            worldCoordinator,
            speechLayerRefreshers,
            globalDir,
            platformPlugins,
            platformHost,
          });
        },
        restart: () => {
          app.relaunch();
          app.quit();
        },
      });
    }
  })().catch((error) => {
    console.error(error.message || '平台启动未完成');
    app.exit(1);
  });
}
module.exports = { startApplication };
