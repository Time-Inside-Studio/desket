import { dailyActions } from './components/daily-actions';
import { createWindowView } from '../../shared/window-view';
import { companionRecords } from '../companion-records';
import { attachPromptEditor } from '../prompt-editor';
import { appearanceOverview } from '../../shared/appearance-view';
import { publishOptions } from '../../shared/window-options';
import { archivePresentation } from '../character-archive-view';
import { characterSettingsLists } from '../legacy-settings-lists';
import { journalView, recentEvents } from '../panel-journal';
import { interactionParts } from '../interaction-parts';
import { dialogueLibraryView } from '../dialogue-library-view';
import { aboutView, modelLogs } from '../diagnostics-view';

type RolePack = {
  name: string;
  presentation: {
    avatar?: string;
    latinName?: string;
    voice?: unknown;
    localized?: Record<string, { name?: string; latinName?: string }>;
  };
  features?: { archive?: boolean };
};
export type Appearance = 'light' | 'dark';
type PanelApi = {
  characterAsset(file: string): string;
  panelAppearance(): Promise<Appearance | null>;
  onPanelAppearance(listener: (appearance: Appearance) => void): () => void;
};
export const panelApi: PanelApi = Reflect.get(window, 'desket');

export const genericCharacter = createWindowView<{ generic: boolean; pack?: RolePack; platformManaged?: boolean }>({
  generic: false,
});
const publishGenericCharacter = (generic: boolean, pack: RolePack, platformManaged: boolean) =>
  genericCharacter.publishSync({ generic, pack, platformManaged });
export const roleTheme = createWindowView<unknown>(null);

window.DesketLibraryView = dialogueLibraryView;
window.renderPanelJournal = journalView.publishSync;
window.renderRecentEvents = recentEvents.publish;
window.characterSettingsLists = characterSettingsLists;
window.renderDailyActions = dailyActions.publish;
window.renderInteractionParts = interactionParts.publish;
window.renderPanelAbout = aboutView.publish;
window.renderModelLogs = modelLogs.publish;

window.renderWindowOptions = publishOptions;
window.renderAppearanceOverview = appearanceOverview.publish;

window.attachPromptEditor = attachPromptEditor;
window.renderCompanionRecords = companionRecords;
window.renderCharacterArchive = archivePresentation;

window.renderGenericCharacterPreferences = publishGenericCharacter;
window.renderCurrentRoleTheme = roleTheme.publish;

declare global {
  interface Window {
    renderDailyActions: typeof dailyActions.publish;
    renderGenericCharacterPreferences: typeof publishGenericCharacter;
    renderCurrentRoleTheme: typeof roleTheme.publish;
  }
}
