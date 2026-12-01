import { useEffect, useLayoutEffect, useState } from 'react';
import { localizedRoleName } from '../../shared/i18n';
import { useTranslation } from 'react-i18next';
import { mountWindow } from '../../shared/mount-window';
import { ScrollArea } from '../../shared/ui/scroll-area';
import { ThemeScope } from '../platform/theme';
import { type Appearance, genericCharacter, panelApi, roleTheme } from './window-bridge';
import { PanelNavigation } from './components/navigation';
import { Overview } from './components/overview';
import { Journal } from './components/journal';
import { Interaction } from './components/interaction';
import { DialogueLibrary } from './components/dialogue-library';
import { Settings } from './components/settings';
import { Memory } from './components/memory';
import { Archive } from './components/archive';
import { Diagnostics } from './components/diagnostics';

function Panel() {
  const { t, i18n } = useTranslation();
  const theme = roleTheme.useSnapshot();
  const [appearance, setAppearance] = useState<Appearance>('light');
  const { generic, pack, platformManaged } = genericCharacter.useSnapshot();
  const name = pack ? localizedRoleName(pack, i18n.language) : '';
  const latinName = pack?.presentation.localized?.[i18n.language]?.latinName ?? pack?.presentation.latinName;
  const avatar = pack?.presentation.avatar ? panelApi.characterAsset(pack.presentation.avatar) : undefined;
  useEffect(() => {
    let hasUpdate = false;
    let active = true;
    const unsubscribe = panelApi.onPanelAppearance((next) => {
      hasUpdate = true;
      setAppearance(next);
    });
    void panelApi
      .panelAppearance()
      .then((current) => {
        if (active && !hasUpdate && current) setAppearance(current);
      })
      .catch(() => null);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  useLayoutEffect(() => {
    document.documentElement.dataset.platformAppearance = appearance;
  }, [appearance]);
  return (
    <ThemeScope theme={theme} className="app-shell current-role bg-background text-foreground">
      <PanelNavigation
        platformManaged={platformManaged}
        hasArchive={!!pack?.features?.archive}
        name={name}
        latinName={latinName}
        avatar={avatar}
      />
      <header className="platform-window-bar current-role-titlebar">
        <span>{t(($) => $['core-panel-identity-title'])}</span>
      </header>
      <ScrollArea
        className="current-role-scroll min-h-0 min-w-0"
        viewport={{ id: 'panel-main-viewport', className: 'overscroll-contain' }}
      >
        <main>
          <Overview generic={generic} />
          <Journal />
          <Interaction generic={generic} name={name} />
          <DialogueLibrary generic={generic} name={name} />
          <Settings generic={generic} name={name} hasVoice={!!pack?.presentation.voice} />
          <Memory />
          <Archive generic={generic} />
          <Diagnostics />
        </main>
      </ScrollArea>
      <div
        id={'toast'}
        className="fixed bottom-[24px] left-1/2 z-20 max-w-[85%] -translate-x-1/2 border border-primary bg-card px-[20px] py-[12px] text-[13px] text-foreground shadow-[0_5px_25px_rgb(20_22_30_/_12%)]"
        role={'status'}
        hidden
      />
    </ThemeScope>
  );
}

mountWindow(<Panel />);
