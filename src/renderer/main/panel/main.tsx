import { useWindowAppearance } from '../../shared/window-appearance';
import { localizedRoleName } from '../../shared/i18n';
import { useTranslation } from 'react-i18next';
import { mountWindow } from '../../shared/mount-window';
import { Notice } from '../../shared/ui/page-layout';
import { ScrollArea } from '../../shared/ui/scroll-area';
import { ThemeScope } from '../platform/theme';
import { genericCharacter, panelApi, roleTheme } from './window-bridge';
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
  useWindowAppearance(panelApi);
  const { generic, pack, platformManaged } = genericCharacter.useSnapshot();
  const name = pack ? localizedRoleName(pack, i18n.language) : '';
  const latinName = pack?.presentation.localized?.[i18n.language]?.latinName ?? pack?.presentation.latinName;
  const avatar = pack?.presentation.avatar ? panelApi.characterAsset(pack.presentation.avatar) : undefined;
  return (
    <ThemeScope theme={theme} data-navigation="side" className="app-shell current-role bg-background text-foreground">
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
          <Interaction />
          <DialogueLibrary generic={generic} name={name} />
          <Settings generic={generic} name={name} hasVoice={!!pack?.presentation.voice} />
          <Memory />
          <Archive generic={generic} name={name} />
          <Diagnostics />
        </main>
      </ScrollArea>
      <Notice
        id="toast"
        className="fixed bottom-wide left-1/2 z-20 role-toast -translate-x-1/2 py-row shadow-floating"
        hidden
      />
    </ThemeScope>
  );
}

mountWindow(<Panel />);
