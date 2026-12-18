function createMenus({
  nativeTextFor,
  EdgeEmerge,
  characterPack,
  authorLocal,
  edgeEmergeUnavailable,
  startEdgeEmerge,
  setSettings,
  recoverEdgePeek,
  place,
  movePet,
  remember,
  persist,
  interfaceLocale,
  dialogueComposition,
  S,
  art,
  doAction,
  toolbarUI,
  platformSettings,
  hugUnavailable,
  openMini,
  openLongChat,
  worldCoordinator,
  platformHost,
  notify,
  roleInteraction,
  localizedReason,
  platformPlugins,
  openScene,
  openPanel,
  clothesMenu,
  expressionMenu,
  currentPose,
  expressionNames,
  screen,
  G,
  broadcast,
  settingsVersion,
  hidePet,
  lifecycle,
  characterLibrary,
  live,
}) {
  function edgePeekMenu(text = nativeTextFor()) {
    return [
      ...(EdgeEmerge.supported(
        characterPack.manifest.characterId,
        live.pet && !live.pet.isDestroyed() ? authorLocal(live.pet.getBounds()) : {},
      )
        ? [
            {
              label: text(($) => $['native-peek-from-edge']),
              enabled: !edgeEmergeUnavailable(),
              click: startEdgeEmerge,
            },
          ]
        : []),
      {
        label: text(($) => $['native-side-peek-angle']),
        submenu: [
          ['horizontal', ($) => $['native-edge-angle-horizontal']],
          ['upward', ($) => $['native-edge-angle-tilted']],
        ].map(([value, label]) => ({
          label: text(label),
          type: 'radio',
          checked: live.state.settings.edgePeekMode === value,
          click: () => setSettings({ edgePeekMode: value }),
        })),
      },
      {
        label: text(($) => $['native-return-screen-release-support']),
        click: () => {
          recoverEdgePeek();
          live.worldRole?.interrupt('用户恢复位置');
          const b = place(live.pet.getBounds());
          movePet(b.x, b.y);
          remember();
          persist();
        },
      },
    ];
  }

  function poseMenu(text = nativeTextFor(), locale = interfaceLocale()) {
    return [
      ...Object.entries(dialogueComposition.poseNames).map(([pose, label]) => ({
        label: characterPack.manifest.presentation.localized?.[locale]?.labels?.poses?.[pose] || label,
        type: 'radio',
        checked: live.state.settings.pose === pose && !S.sleeping(live.state),
        enabled: !!art.poses[pose]?.bodies[live.state.settings.outfit],
        click: () => {
          if (S.sleeping(live.state)) doAction('rest');
          setSettings({ pose, behaviorMode: 'fixed' });
        },
      })),
      {
        label: text(S.sleeping(live.state) ? ($) => $['native-wake'] : ($) => $['native-rest']),
        click: () => doAction('rest'),
      },
    ];
  }
  function requestWardrobe(tab) {
    if (toolbarUI.menuOpen) {
      live.wardrobeRequest = tab;
      return;
    }
    void live.wardrobeController?.open(tab);
  }
  function appearanceEntry(label, tab, submenu) {
    const wardrobe =
      !!live.pet?.nativeFrames?.candidate &&
      (typeof platformSettings === 'undefined' || !platformSettings || platformSettings.appearanceMode() !== 'classic');
    return wardrobe ? { label, click: () => requestWardrobe(tab) } : { label, submenu };
  }
  function desktopMenu() {
    const text = nativeTextFor(),
      unavailable = hugUnavailable(),
      locale = interfaceLocale();
    return [
      { label: text(($) => $['native-tray-quick-chat']), click: openMini },
      { label: text(($) => $['native-tray-chat-window']), click: openLongChat },
      ...(worldCoordinator?.roles.size > 1
        ? [
            {
              label: text(($) => $['native-tray-multi-chat']),
              click: () => {
                void platformHost
                  .openMultiChat()
                  .catch((error) =>
                    notify(require('./platform/native-dialog-i18n.cjs').translateKnownMessage(error.message, text)),
                  );
              },
            },
          ]
        : []),
      { type: 'separator' },
      { label: text(($) => $['native-feed']), enabled: roleInteraction.enabled, click: () => doAction('feed') },

      {
        label: unavailable
          ? text(($) => $['native-hug-reason'], { reason: localizedReason(unavailable, text) })
          : text(($) => $['native-hug']),
        enabled: !unavailable,
        click: () => doAction('hug'),
      },
      {
        label: text(($) => $['native-voice-clip']),
        enabled: !unavailable && live.state.settings.voiceSound && live.state.settings.voiceVolume > 0,
        click: () => doAction('voice'),
      },
      {
        label: text(S.sleeping(live.state) ? ($) => $['native-wake-character'] : ($) => $['native-take-rest']),
        enabled: roleInteraction.enabled,
        click: () => doAction('rest'),
      },
      {
        label: text(
          roleInteraction.enabled
            ? ($) => $['native-scene-interaction']
            : ($) => $['native-scene-interaction-local-interaction-disabled'],
        ),
        enabled: roleInteraction.enabled && !!platformPlugins.get('scene.runtime', 'scene'),
        click: () => openScene('crown'),
      },
      { label: text(($) => $['native-touch-edge-dialogue']), click: () => openPanel('library') },
      ...(live.worldRole ? worldActionMenu(text) : []),
      { type: 'separator' },
      appearanceEntry(
        text(($) => $['native-change-outfit']),
        'outfit',
        clothesMenu(text, !live.pet?.nativeFrames),
      ),
      appearanceEntry(
        text(($) => $['native-change-expression']),
        'expression',
        expressionMenu(live.state.settings, currentPose(), setSettings, expressionNames().data, text),
      ),
      appearanceEntry(
        text(($) => $['native-pose']),
        'pose',
        poseMenu(text, locale),
      ),
      ...(typeof live.wardrobeController !== 'undefined' && live.wardrobeController?.view().pending
        ? [
            { label: text(($) => $['native-wardrobe-pending']), click: () => requestWardrobe('outfit') },
            {
              label: text(($) => $['native-wardrobe-cancel-pending']),
              click: () => live.wardrobeController.cancelPending(),
            },
          ]
        : []),
      { type: 'separator' },
      {
        label: text(($) => $['native-desktop-walk']),
        type: 'checkbox',
        checked: live.state.settings.walking,
        click: () => setSettings({ walking: !live.state.settings.walking }),
      },
      ...edgePeekMenu(text),
      {
        label: text(($) => $['native-return-primary-display']),
        click: () => {
          const a = screen.getPrimaryDisplay().workArea,
            b = live.pet.getBounds();
          live.state.settings.displayId = String(screen.getPrimaryDisplay().id);
          live.pet.setBounds(G.clampBounds({ ...b, x: a.x + a.width - b.width - 24, y: a.y + a.height - b.height }, a));
          live.mover.reset(live.pet.getBounds().x);
          live.roamAnchor = live.pet.getBounds().x;
          remember();
          persist();
          broadcast();
        },
      },
      { type: 'separator' },
      ...(
        [
          ['alwaysOnTop', ($) => $['native-always-top']],
          ['lockPosition', ($) => $['native-lock-position']],
          ['lockSize', ($) => $['native-lock-size']],
          ['clickThrough', ($) => $['native-click-through-disable-from-tray']],
          ['focusMode', ($) => $['native-focus-mode-ctrl-alt-f']],
        ] as const
      ).map(([key, label]) => ({
        label: text(label),
        type: 'checkbox',
        checked: !!live.state.settings[key],
        click: () => setSettings({ [key]: !live.state.settings[key] }),
      })),
      { type: 'separator' },
      { label: text(($) => $['native-companion-journal']), click: () => openPanel('companion') },
      {
        label: text(($) => $['native-current-character-settings']),
        click: () =>
          platformHost.navigate({
            page: 'role',
            characterId: characterPack.manifest.characterId,
            version: settingsVersion,
            section: 'character',
          }),
      },
      { type: 'separator' },
      { label: text(($) => $['native-tray-hide-pet']), click: hidePet },
      {
        label: text(($) => $['native-pet-save-exit']),
        enabled: !live.quitting,
        click: async () => {
          const result = await platformHost.stopInstance(lifecycle.context.instance.instanceId);
          if (result?.error) platformHost.show();
        },
      },
    ];
  }
  function worldActionMenu(text = nativeTextFor()) {
    const own = lifecycle.context.instance.instanceId,
      targets = [...worldCoordinator.roles.keys()]
        .filter((id) => id !== own)
        .map((id) => {
          const row = worldCoordinator.read(id);
          let label = row?.name || text(($) => $['native-other-character']);
          try {
            if (row?.characterId)
              label =
                characterLibrary.resolve(row.characterId, row.version).display?.(interfaceLocale())?.name || label;
          } catch {}
          return { id, label };
        });
    if (!targets.length && !live.worldRole.view().seat) return [];
    const greet = targets.map(({ id, label }) => ({
      label,
      click: () => {
        try {
          worldCoordinator.start({ instanceIds: [own, id], kind: 'greet' });
        } catch (error) {
          notify(error.message);
        }
      },
    }));
    const ride = targets.map(({ id, label }) => ({
      label,
      enabled: live.worldRole.canRide(id),
      click: () => {
        if (!live.worldRole?.ride(id))
          notify(text(($) => $['native-cannot-ride-character-now-check-their-state-available']));
      },
    }));
    return [
      {
        label: text(($) => $['native-interact-other-characters']),
        submenu: [
          ...(live.worldRole.view().seat
            ? [{ label: text(($) => $['native-stop-riding']), click: () => live.worldRole?.interrupt('用户恢复位置') }]
            : []),
          { label: text(($) => $['native-greet']), enabled: greet.length > 0, submenu: greet },
          { label: text(($) => $['native-ride']), enabled: ride.some((item) => item.enabled), submenu: ride },
        ],
      },
    ];
  }

  return { desktopMenu, poseMenu };
}
module.exports = { createMenus };
