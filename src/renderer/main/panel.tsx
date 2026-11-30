import { useCompanionText } from '../shared/companion-text';
import { usePanelText } from '../shared/panel-text';
import { localizedRoleName } from '../shared/i18n';
import { useTranslation } from 'react-i18next';
import { createWindowView } from '../shared/window-view';
import { CompanionMemory, CompanionPresentation } from './companion-settings';
import { companionRecords } from './companion-records';
import { attachPromptEditor, PromptEditor } from './prompt-editor';
import { appearanceOverview, AppearanceOverview } from '../shared/appearance-view';
import { publishOptions, WindowOptions } from '../shared/window-options';
import { CharacterLibrary } from './character-library';
import { archivePresentation, ArchiveContent, ArchiveDetail, ArchiveNavigation } from './character-archive-view';
import { ImageSettingsPanel, QqSettingsPanel, WorldbookPanel } from './character-settings';
import { characterSettingsLists } from './legacy-settings-lists';
import { BackupPanel } from './backup-panel';
import { journalView, PanelJournal, recentEvents, RecentEvents } from './panel-journal';
import { interactionParts, InteractionParts } from './interaction-parts';
import { dialogueLibraryView, LibraryCombos, LibraryRows, LibrarySelect } from './dialogue-library-view';
import { NativeSelect } from '../shared/ui/native-select';
import { mountWindow } from '../shared/mount-window';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { Textarea } from '../shared/ui/textarea';
import {
  aboutView,
  AboutComponents,
  AboutReleaseNotes,
  AboutVersion,
  modelLogs,
  ModelLogList,
  ModelUsage,
} from './diagnostics-view';

const hours = Array.from({ length: 24 }, (_, hour) => (
  <option key={hour} value={hour}>{`${String(hour).padStart(2, '0')}:00`}</option>
));

const genericCharacter = createWindowView<{ generic: boolean; pack?: any; platformManaged?: boolean }>({
  generic: false,
});
const publishGenericCharacter = (generic: boolean, pack: any, platformManaged: boolean) =>
  genericCharacter.publishSync({ generic, pack, platformManaged });

function CharacterPreferences({ generic = false, name = '' }: { generic?: boolean; name?: string }) {
  const __companionText = useCompanionText();
  const text = usePanelText();
  return (
    <>
      <details
        className={
          'settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]'
        }
        id={'character-editor'}
        open
      >
        <summary>
          <span>
            <b>
              {generic
                ? text(($) => $['panel-companionship-with'], { name })
                : __companionText(($) => $['companion-bunji-s-relationship-settings'])}
            </b>
            <small>{__companionText(($) => $['companion-address-relationship-and-speech-habits'])}</small>
          </span>
          <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
            {__companionText(($) => $['companion-expand'])}
          </i>
        </summary>
        <form id={'character-form'} className={'settings-content settings-form border-t border-border p-[15px_16px]'}>
          <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
            {generic
              ? text(
                  ($) =>
                    $[
                      'panel-set-this-character-s-form-of-address-relationship-and-companionship-preferences-they-are-saved-in-this-character-s-profile'
                    ],
                )
              : __companionText(
                  ($) =>
                    $[
                      'companion-the-original-character-s-speech-relationships-and-world-remain-intact-these-preferences-only-guide-how-you-interact'
                    ],
                )}
          </p>
          <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
            <Label>
              {__companionText(($) => $['companion-name-to-use'])}
              <Input
                id={'address'}
                type={'text'}
                maxLength={600}
                placeholder={__companionText(($) => $['companion-for-example-your-name'])}
              />
            </Label>
            <Label>
              {__companionText(($) => $['companion-relationship'])}
              <Input
                id={'relationship'}
                type={'text'}
                maxLength={600}
                placeholder={
                  generic
                    ? text(($) => $['panel-for-example-desktop-companion'])
                    : __companionText(($) => $['companion-for-example-lovers-living-together'])
                }
              />
            </Label>
          </div>
          <Label>
            {__companionText(($) => $['companion-speech-or-address-habits'])}
            <Input
              id={'catchphrase'}
              type={'text'}
              maxLength={600}
              placeholder={__companionText(
                ($) => $['companion-for-example-a-preferred-name-the-original-tone-still-takes-precedence'],
              )}
            />
          </Label>
          <Label>
            {__companionText(($) => $['companion-additional-preferences'])}
            <Textarea
              className="field-sizing-fixed min-h-0"
              id={'character-notes'}
              rows={2}
              maxLength={600}
              placeholder={__companionText(($) => $['companion-an-agreement-for-him-to-remember'])}
            />
          </Label>
          <Label>
            {__companionText(($) => $['companion-confirmed-original-story-message-groups'])}
            <Textarea
              className="field-sizing-fixed min-h-0"
              id={'story-groups'}
              rows={2}
              maxLength={2400}
              placeholder={__companionText(
                ($) =>
                  $[
                    'companion-for-example-message-11-5-0-separate-with-commas-or-newlines-leave-blank-to-use-only-verified-daily-data'
                  ],
              )}
            />
          </Label>
          <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
            {__companionText(
              ($) =>
                $[
                  'companion-enter-only-message-group-ids-you-have-confirmed-belong-to-the-current-story-remove-the-last-numeric-segment-from-a-line-id-bunji-s-graduation-meeting-the-protagonist-s-mother-and-living-together-endings-are-confirmed-by-default-other-plots-do-not-unlock-based-on-chat-or-clothing-and-the-game-s-event-conditions-have-not-been-recreated-changing-the-story-clears-the-last-six-ai-conversation-turns-while-keeping-the-notes'
                ],
            )}
          </p>
          <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
            <Label>
              {__companionText(($) => $['companion-current-relationship'])}
              <Input id={'story-branch'} type={'text'} defaultValue={'恋人 · 同居中（示例角色线结局后）'} readOnly />
            </Label>
            <Label>
              {__companionText(($) => $['companion-currently-intoxicated'])}
              <Input id={'story-drunk'} type={'checkbox'} />
            </Label>
          </div>
          <div className={'row flex items-center justify-between gap-[16px]'}>
            <span />
            <Button variant="ghost" className={'primary'} type={'submit'}>
              {__companionText(($) => $['companion-save-relationship-settings'])}
            </Button>
          </div>
        </form>
      </details>
      <form
        id={'persona-form'}
        className={
          'settings-card settings-form bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[15px_16px] mb-[16px]'
        }
      >
        <h2>{__companionText(($) => $['companion-speech-style-and-relationship-notes'])}</h2>
        <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
          {__companionText(
            ($) =>
              $[
                'companion-personal-preferences-do-not-override-the-original-character-s-identity-relationships-or-world-these-are-saved-separately-from-api-settings'
              ],
          )}
        </p>
        <Label>
          {__companionText(($) => $['companion-character-speech-style'])}
          <Textarea className="field-sizing-fixed min-h-0" id={'persona'} rows={3} maxLength={3000} />
        </Label>
        <Label>
          {__companionText(($) => $['companion-relationship-notes'])}
          <Textarea
            className="field-sizing-fixed min-h-0"
            id={'notes'}
            rows={2}
            maxLength={1200}
            placeholder={__companionText(
              ($) => $['companion-names-preferences-or-agreements-you-want-him-to-remember'],
            )}
          />
        </Label>
        <div className={'row flex items-center justify-between gap-[16px]'}>
          <span
            id={'persona-save-status'}
            className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
            role={'status'}
          />
          <Button variant="ghost" className={'primary'} type={'submit'}>
            {__companionText(($) => $['companion-save-speech-style-and-notes'])}
          </Button>
        </div>
      </form>
    </>
  );
}

function Panel() {
  const __companionText = useCompanionText();
  const text = usePanelText();
  const { i18n } = useTranslation();
  const { generic, pack, platformManaged } = genericCharacter.useSnapshot();
  const name = pack ? localizedRoleName(pack, i18n.language) : '';
  return (
    <>
      <aside>
        <div className={'brand flex items-center gap-[10px] shrink-0'}>
          <div className={'brand-character'}>
            <span className={'brand-avatar'}>
              <img
                alt={__companionText(($) => $['companion-character-avatar'])}
                width={612}
                height={377}
                draggable={'false'}
              />
            </span>
            <span className={'brand-name'}>
              <b>{__companionText(($) => $['companion-character'])}</b>
              <small />
            </span>
          </div>
        </div>
        <div className={'side-caption'}>{__companionText(($) => $['companion-spend-a-normal-day-together'])}</div>
        <div className={'panel-nav-shell'}>
          <Button
            variant="ghost"
            id={'panel-nav-prev'}
            className={'panel-nav-arrow'}
            type={'button'}
            aria-label={__companionText(($) => $['companion-scroll-main-navigation-left'])}
            aria-controls={'panel-nav'}
            hidden
          >
            {'‹'}
          </Button>
          <nav id={'panel-nav'} aria-label={__companionText(($) => $['companion-main-navigation'])}>
            <Button variant="ghost" data-tab={'companion'} className={'active'}>
              <span>{'◈'}</span>
              {__companionText(($) => $['companion-companion-notes'])}
            </Button>
            <Button variant="ghost" data-tab={'interaction'}>
              <span>{'◇'}</span>
              {__companionText(($) => $['companion-solo-scene-interaction'])}
            </Button>
            <Button variant="ghost" data-tab={'library'}>
              <span>{'◇'}</span>
              {__companionText(($) => $['companion-touch-and-edge-dialogue'])}
            </Button>
            <Button variant="ghost" data-tab={'chat'}>
              <span>{'◌'}</span>
              {__companionText(($) => $['companion-chat-history'])}
            </Button>
            <Button variant="ghost" data-tab={'settings'}>
              {platformManaged ? (
                text(($) => $['panel-platform-settings'])
              ) : (
                <>
                  <span>{'☷'}</span>
                  {__companionText(($) => $['companion-preferences'])}
                </>
              )}
            </Button>
            <Button variant="ghost" id={'memory-nav'} type={'button'} data-tab={'memory'}>
              <span>{'◇'}</span>
              {__companionText(($) => $['companion-memory-summary'])}
            </Button>
            <Button variant="ghost" data-tab={'bunji'}>
              <span>{'◆'}</span>
              {__companionText(($) => $['companion-character-archive'])}
            </Button>
            <Button variant="ghost" data-tab={'logs'}>
              <span>{'≡'}</span>
              {__companionText(($) => $['companion-log'])}
            </Button>
            <Button variant="ghost" data-tab={'about'} aria-controls={'app-about'}>
              <span>{'ⓘ'}</span>
              {__companionText(($) => $['companion-about'])}
            </Button>
          </nav>
          <Button
            variant="ghost"
            id={'panel-nav-next'}
            className={'panel-nav-arrow'}
            type={'button'}
            aria-label={__companionText(($) => $['companion-scroll-main-navigation-right'])}
            aria-controls={'panel-nav'}
            hidden
          >
            {'›'}
          </Button>
        </div>
        <div className={'side-bottom text-[11px] whitespace-nowrap text-foreground'}>
          <span className={'online-dot inline-block w-[6px] h-[6px] bg-card mr-[5px] rounded-full'} />{' '}
          <span id={'side-status'}>{__companionText(($) => $['companion-companionship-active-locally'])}</span>
          <small>{generic ? text(($) => $['panel-desktop-companion'], { name }) : '示例角色 · 原作角色陪伴'}</small>
          <span className={'version'}>{'PERSONAL EDITION · 0.1'}</span>
        </div>
      </aside>
      <main className="px-(--panel-padding) pt-6 pb-8">
        <section id={'companion'} className="page platform-enter m-auto">
          <header>
            <h1>{__companionText(($) => $['companion-companion-notes'])}</h1>
          </header>
          <div className={'companion-overview grid items-stretch grid-cols-[minmax(0,1fr)_280px] gap-[18px]'}>
            <div
              className={
                'hero game-frame relative flex min-h-[248px] h-[248px] overflow-hidden border border-border rounded-[5px] bg-card shadow-none'
              }
            >
              <div className={'hero-copy relative z-[1] w-[54%] p-[23px_27px]'}>
                <h2 id={'greeting'} />
                <p id={'hero-note'} />
              </div>
              <div className={'portrait relative flex-1 h-full overflow-hidden'}>
                <div
                  className={
                    'halo absolute w-[245px] h-[245px] left-[50%] top-[35px] -translate-x-1/2 border border-border rounded-[50%]'
                  }
                />
                <canvas
                  id={'portrait'}
                  className="absolute inset-0 h-full w-full"
                  width={430}
                  height={500}
                  aria-label={__companionText(($) => $['companion-bunji-character-artwork'])}
                />
                <span
                  className={
                    'portrait-label absolute tracking-[2px] text-foreground bottom-[8px] right-[20px] [font:10px_Segoe_UI,sans-serif]'
                  }
                >
                  {'BUNJI / 示例角色'}
                </span>
              </div>
            </div>
            <div className={'stat-grid grid grid-cols-[repeat(3,1fr)] gap-[12px] m-[15px_0_20px]'}>
              <article>
                <div>
                  <span>{__companionText(($) => $['companion-fullness'])}</span>
                  <b id={'hunger-value'}>{'—'}</b>
                </div>
                <progress id={'hunger'} max={'100'} />
                <small>{__companionText(($) => $['companion-remember-to-eat-well-together'])}</small>
              </article>
              <article>
                <div>
                  <span>{__companionText(($) => $['companion-energy'])}</span>
                  <b id={'energy-value'}>{'—'}</b>
                </div>
                <progress id={'energy'} max={'100'} />
                <small>{__companionText(($) => $['companion-rest-matters-too'])}</small>
              </article>
              <article>
                <div>
                  <span>{__companionText(($) => $['companion-cleanliness'])}</span>
                  <b id={'cleanliness-value'}>{'—'}</b>
                </div>
                <progress id={'cleanliness'} max={'100'} />
              </article>
            </div>
          </div>
          <details id={'daily-actions'} className={'daily-drawer'}>
            <summary>
              <span>
                <b>{__companionText(($) => $['companion-daily-interaction'])}</b>
                <small>{__companionText(($) => $['companion-have-something-to-eat-or-take-a-break-together'])}</small>
              </span>
              <span
                className={'drawer-indicator'}
                data-expand-label={__companionText(($) => $['companion-expand'])}
                data-collapse-label={__companionText(($) => $['companion-collapse'])}
                aria-hidden={'true'}
              />
            </summary>
            <div className={'drawer-content'}>
              <div className={'action-grid grid grid-cols-[repeat(5,1fr)] gap-[8px] mt-[15px]'}>
                <Button variant="ghost" data-action={'pet'}>
                  {__companionText(($) => $['companion-pat-head'])}
                </Button>
                <Button variant="ghost" data-action={'feed'}>
                  {__companionText(($) => $['companion-eat-together'])}
                </Button>
                <Button variant="ghost" data-action={'play'}>
                  {__companionText(($) => $['companion-move-around'])}
                </Button>
                <Button variant="ghost" data-action={'hug'} id={'hug-action'}>
                  {__companionText(($) => $['companion-hug'])}
                </Button>
                <span
                  id={'hug-status'}
                  className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
                  role={'status'}
                />
                <Button variant="ghost" data-action={'voice'} id={'voice-action'}>
                  {__companionText(($) => $['companion-short-voice'])}
                </Button>
                <span
                  id={'voice-status'}
                  className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
                  role={'status'}
                />
                <Button variant="ghost" data-action={'wine'}>
                  {__companionText(($) => $['companion-drink-alcohol'])}
                </Button>
                <Button variant="ghost" data-action={'drink'}>
                  {__companionText(($) => $['companion-have-a-drink'])}
                </Button>
                <Button variant="ghost" data-action={'groom'}>
                  {__companionText(($) => $['companion-brush-fur'])}
                </Button>
                <Button variant="ghost" data-action={'massage'}>
                  {__companionText(($) => $['companion-massage-muscles'])}
                </Button>
                <Button variant="ghost" data-action={'bath'}>
                  {__companionText(($) => $['companion-take-a-bath'])}
                </Button>
                <Button variant="ghost" data-action={'rest'} id={'rest-action'}>
                  {__companionText(($) => $['companion-take-a-break'])}
                </Button>
              </div>
            </div>
          </details>
          <div className={'recent-heading flex justify-between items-center'}>
            <h2>{__companionText(($) => $['companion-recent-interactions'])}</h2>
            <Button variant="ghost" id={'all-events'} className={'text-button'}>
              {__companionText(($) => $['companion-all-records'])}
            </Button>
          </div>
          <RecentEvents />
          <p
            className={
              'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground text-[10px]! text-foreground!'
            }
            id={'relationship-summary'}
          >
            {generic
              ? text(($) => $['panel-interactions-follow-this-character-s-profile-and-companionship-preferences'])
              : '示例角色线结局后 · 主角已毕业，示例角色见过主角母亲，两人已交往并开始同居。'}
          </p>
        </section>
        <section
          id={'chat'}
          className="page platform-enter m-auto flex h-[calc(100vh_-_113px)] min-h-[430px] flex-col"
          hidden
        >
          <header className={'row flex items-center justify-between gap-[16px]'}>
            <div>
              <h1>{__companionText(($) => $['companion-chat-history'])}</h1>
              <p id={'chat-status'} role={'status'} hidden />
            </div>
            <div className={'row flex items-center justify-between gap-[16px]'}>
              <Button
                variant="ghost"
                className={'text-button min-h-[32px] px-[10px] py-[5px] text-[11px]'}
                id={'clear-history'}
              >
                {__companionText(($) => $['companion-reset-conversation-context'])}
              </Button>
              <Button variant="ghost" className={'secondary'} id={'delete-chat-history'}>
                {__companionText(($) => $['companion-clear-chat-history'])}
              </Button>
            </div>
          </header>
          <div
            className={
              'journal-tools flex justify-between items-center pb-[11px] shrink-0 border-b border-border gap-[12px]'
            }
          >
            <nav id={'journal-filters'} aria-label={__companionText(($) => $['companion-record-type'])}>
              <Button variant="ghost" data-kind={'all'} className={'active'}>
                {__companionText(($) => $['companion-all'])}
              </Button>
              <Button variant="ghost" data-kind={'chat'}>
                {__companionText(($) => $['companion-chat'])}
              </Button>
              <Button variant="ghost" data-kind={'interaction'}>
                {__companionText(($) => $['companion-interactions'])}
              </Button>
              <Button variant="ghost" data-kind={'event'}>
                {__companionText(($) => $['companion-relationship-events'])}
              </Button>
            </nav>
            <Label>
              {__companionText(($) => $['companion-date'])}
              <Input
                id={'journal-date'}
                type={'date'}
                aria-label={__companionText(($) => $['companion-filter-records-by-date'])}
              />
            </Label>
          </div>
          <Button
            variant="ghost"
            id={'new-records'}
            className="my-[6px] min-h-[28px] self-center border-border bg-card px-[13px] py-[4px] text-[11px] text-foreground"
            hidden
          >
            {__companionText(($) => $['companion-new-entries-view-latest'])}
          </Button>
          <PanelJournal />
          <footer className={'journal-footer flex items-center gap-[12px] pt-[11px] shrink-0 border-t border-border'}>
            <Button variant="ghost" id={'load-older'} className={'text-button'} hidden>
              {__companionText(($) => $['companion-load-older-records'])}
            </Button>
            <span id={'journal-count'} role={'status'} />
            <Button variant="ghost" id={'desktop-chat'} className={'primary'}>
              {__companionText(($) => $['companion-chat-on-the-desktop'])}
            </Button>
          </footer>
          <p className={'chat-privacy m-0 mt-[10px] text-[10px] text-foreground'}>
            {__companionText(
              ($) =>
                $[
                  'companion-notes-are-stored-locally-chat-sends-only-the-last-six-conversation-turns-reset-conversation-context-keeps-the-notes-clear-chat-history-removes-chats-from-the-notes-and-ordinary-backups-while-keeping-interactions-long-term-memories-and-important-events-historical-upgrade-snapshots-and-qq-bridge-records-are-unaffected'
                ],
            )}
          </p>
        </section>
        <section id={'interaction'} className="page platform-enter m-auto" hidden>
          <header>
            <div className={'eyebrow'}>{'BUNJI / INTERACTION'}</div>
            <h1>{__companionText(($) => $['companion-solo-scene-interaction'])}</h1>
            <p>
              {generic
                ? text(($) => $['panel-choose-an-appearance-and-interact-with'], { name })
                : __companionText(($) => $['companion-choose-a-body-part-to-interact-with-the-current-character'])}
              <span id={'panel-mode'} />
            </p>
            <Button variant="ghost" data-tab={'library'}>
              {__companionText(($) => $['companion-configure-touch-interactions-and-dialogue'])}
            </Button>
          </header>
          <div className={'interaction-layout grid gap-[18px] grid-cols-[1.15fr_1fr]'}>
            <div
              className={
                'settings-card bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[20px] mb-[16px]'
              }
            >
              <h2>{__companionText(($) => $['companion-appearance'])}</h2>
              <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                {__companionText(
                  ($) =>
                    $[
                      'companion-an-outfit-includes-the-full-body-artwork-available-options-depend-on-the-installed-layers-preview-on-the-right-the-desktop-character-changes-when-you-apply-it'
                    ],
                )}
              </p>
              <AppearanceOverview Button={Button} variant="ghost" />
              <details id={'appearance'} className="relative flex-none text-[12px]">
                <summary>
                  <svg
                    className={
                      'appearance-entry-icon w-[22px] h-[22px] flex-none fill-none stroke-current stroke-[1.8] [stroke-linecap:round]'
                    }
                    viewBox={'0 0 24 24'}
                    aria-hidden={'true'}
                    focusable={'false'}
                  >
                    <rect x={'5'} y={'10'} width={14} height={11} rx={'2'} />
                    <path d={'M8 10V7a4 4 0 0 1 8 0v3M12 14v3'} />
                  </svg>
                  <span className={'appearance-entry-title flex-1 whitespace-nowrap'}>
                    {__companionText(($) => $['companion-appearance-and-locks'])}
                  </span>
                  <span
                    id={'appearance-lock-status'}
                    className={
                      'appearance-lock-status whitespace-nowrap rounded-[4px] border border-border bg-card px-[7px] py-[2px] text-[10px]'
                    }
                  >
                    {__companionText(($) => $['companion-unlocked'])}
                  </span>
                  <span
                    className={
                      'appearance-entry-arrow w-[8px] h-[8px] flex-none m-[0_3px_4px] border-r-[2px] border-b-[2px] border-current [transform:rotate(45deg)]'
                    }
                    aria-hidden={'true'}
                  />
                </summary>
                <div
                  className={
                    'appearance-popover absolute right-0 top-[calc(100%+10px)] z-10 box-border w-[min(290px,calc(100vw-28px))] rounded-[10px] border border-border bg-card p-[16px] shadow-[0_12px_32px_rgb(20_22_30_/_12%)] grid gap-[12px] max-h-[calc(100dvh-120px)]'
                  }
                >
                  <Label>
                    {__companionText(($) => $['companion-outfit'])}
                    <NativeSelect id={'scene-outfit'}>
                      <WindowOptions id="scene-outfit" />
                    </NativeSelect>
                  </Label>
                  <Label>
                    {__companionText(($) => $['companion-pose'])}
                    <NativeSelect id={'scene-pose'}>
                      <WindowOptions id="scene-pose" />
                    </NativeSelect>
                  </Label>
                  <Label>
                    {__companionText(($) => $['companion-wearing'])}
                    <NativeSelect id={'scene-wear'}>
                      <WindowOptions id="scene-wear" />
                    </NativeSelect>
                  </Label>
                  <Label>
                    {__companionText(($) => $['companion-substate'])}
                    <NativeSelect id={'scene-substate'}>
                      <WindowOptions id="scene-substate" />
                    </NativeSelect>
                  </Label>
                  <Label>
                    {__companionText(($) => $['companion-location'])}
                    <NativeSelect id={'scene-location'}>
                      <WindowOptions id="scene-location" />
                    </NativeSelect>
                  </Label>
                  <Label className={'automatic'}>
                    <Input id={'scene-auto'} type={'checkbox'} />
                    {__companionText(($) => $['companion-change-body-with-the-scene'])}
                  </Label>
                  <p id={'appearance-hint'} />
                  <fieldset
                    className={
                      'appearance-locks grid grid-cols-[1fr_1fr] gap-[10px] p-[10px] m-0 border border-border rounded-[6px]'
                    }
                  >
                    <legend>{__companionText(($) => $['companion-lock-appearance'])}</legend>
                    <Label>
                      <Input id={'lock-outfit'} type={'checkbox'} />
                      {__companionText(($) => $['companion-lock-outfit'])}
                    </Label>
                    <Label>
                      <Input id={'lock-pose'} type={'checkbox'} />
                      {__companionText(($) => $['companion-lock-pose'])}
                    </Label>
                    <Label>
                      <Input id={'lock-body'} type={'checkbox'} />
                      {__companionText(($) => $['companion-lock-body'])}
                    </Label>
                    <Label>
                      <Input id={'lock-location'} type={'checkbox'} />
                      {__companionText(($) => $['companion-lock-location'])}
                    </Label>
                  </fieldset>
                  <div className={'appearance-actions flex flex-wrap gap-[8px]'}>
                    <Button variant="ghost" id={'pause-body'} type={'button'}>
                      {__companionText(($) => $['companion-restore-normal-body'])}
                    </Button>
                    <Button variant="ghost" id={'resume-auto'} type={'button'}>
                      {__companionText(($) => $['companion-unlock-all'])}
                    </Button>
                  </div>
                  <span id={'appearance-error'} className="leading-[1.6] text-destructive" role={'status'} />
                </div>
              </details>
              <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
                <Label>
                  {__companionText(($) => $['companion-pose'])}
                  <NativeSelect id={'pose'}>
                    <WindowOptions
                      id="pose"
                      fallback={
                        <>
                          {' '}
                          <option value={'standing'}>{__companionText(($) => $['companion-stand-together'])}</option>
                          <option value={'sitting'}>{__companionText(($) => $['companion-sit-and-rest'])}</option>{' '}
                        </>
                      }
                    />
                  </NativeSelect>
                </Label>
                <Label>
                  {__companionText(($) => $['companion-outfit'])}
                  <NativeSelect id={'outfit'}>
                    <WindowOptions
                      id="outfit"
                      fallback={
                        <>
                          {' '}
                          <option value={'work'}>{__companionText(($) => $['companion-work-outfit'])}</option>
                          <option value={'casual'}>{__companionText(($) => $['companion-casual-outfit'])}</option>
                          <option value={'suit'}>{__companionText(($) => $['companion-suit'])}</option>
                          <option value={'matsuri'}>{__companionText(($) => $['companion-festival-outfit'])}</option>
                          <option value={'hanra'}>{__companionText(($) => $['companion-partially-undressed'])}</option>
                          <option value={'zenra'}>{__companionText(($) => $['companion-undressed'])}</option>
                          <option value={'exposed'}>{__companionText(($) => $['companion-fully-exposed'])}</option>
                          <option value={'underwear'}>{__companionText(($) => $['companion-underwear'])}</option>{' '}
                        </>
                      }
                    />
                  </NativeSelect>
                </Label>
              </div>
              <Label>
                {__companionText(($) => $['companion-advanced-appearance'])}
                <NativeSelect
                  id={'outfit-substate'}
                  aria-label={__companionText(($) => $['companion-advanced-appearance'])}
                >
                  <WindowOptions
                    id="outfit-substate"
                    fallback={
                      <>
                        {' '}
                        <option value={'default'}>{__companionText(($) => $['companion-default'])}</option>{' '}
                      </>
                    }
                  />
                </NativeSelect>
              </Label>
              <Label className={'check'}>
                <Input id={'helmet'} type={'checkbox'} />
                {__companionText(
                  ($) => $['companion-wear-a-safety-helmet-with-the-work-outfit-on-construction-site-off-rest-area'],
                )}
              </Label>
              <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
                <Label>
                  {__companionText(($) => $['companion-headwear'])}
                  <NativeSelect id={'headwear'}>
                    <WindowOptions id="headwear" />
                  </NativeSelect>
                </Label>
                <Label>
                  {__companionText(($) => $['companion-waist-accessory'])}
                  <NativeSelect id={'waist'}>
                    <WindowOptions id="waist" />
                  </NativeSelect>
                </Label>
              </div>
              <Label className={'check'}>
                <Input id={'shoes'} type={'checkbox'} />
                {__companionText(($) => $['companion-shoe-variants-supported-by-some-outfits-and-poses'])}
              </Label>
              <div id={'expression-controls'}>
                <Label>
                  {__companionText(($) => $['companion-change-expression'])}
                  <NativeSelect id={'expression'}>
                    <WindowOptions id="expression" />
                  </NativeSelect>
                </Label>
                <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
                  <Label>
                    {__companionText(($) => $['companion-choose-eyes'])}
                    <NativeSelect id={'expressionEyes'}>
                      <WindowOptions id="expressionEyes" />
                    </NativeSelect>
                  </Label>
                  <Label>
                    {__companionText(($) => $['companion-choose-mouth'])}
                    <NativeSelect id={'expressionMouth'}>
                      <WindowOptions id="expressionMouth" />
                    </NativeSelect>
                  </Label>
                </div>
                <Label className={'check'}>
                  <Input id={'expressionBlush'} type={'checkbox'} />
                  {__companionText(($) => $['companion-show-blush-with-custom-expression'])}
                </Label>
                <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                  {__companionText(
                    ($) =>
                      $[
                        'companion-the-selected-expression-is-used-at-rest-follows-emotions-temporarily-during-dialogue-and-returns-afterward-custom-eyes-and-mouths-use-the-original-asset-names-and-the-corresponding-artwork-for-each-pose-the-back-view-and-fixed-frames-hide-facial-features-sleep-takes-priority'
                      ],
                  )}
                </p>
              </div>
              <div id={'face-preview-controls'} className="my-[10px] border-y border-border py-2">
                <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                  {__companionText(($) => $['companion-temporary-asset-preview-changes-are-not-saved'])}
                </p>
                <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
                  <Label>
                    {__companionText(($) => $['companion-eyes-preview'])}
                    <NativeSelect id={'preview-eyes'}>
                      <WindowOptions id="preview-eyes" />
                    </NativeSelect>
                  </Label>
                  <Label>
                    {__companionText(($) => $['companion-mouth-preview'])}
                    <NativeSelect id={'preview-mouth'}>
                      <WindowOptions id="preview-mouth" />
                    </NativeSelect>
                  </Label>
                </div>
                <Label className={'check'}>
                  <Input id={'preview-blush'} type={'checkbox'} />
                  {__companionText(($) => $['companion-preview-blush'])}
                </Label>
                <Button variant="ghost" id={'preview-auto'} className={'text-button'}>
                  {__companionText(($) => $['companion-clear-temporary-preview'])}
                </Button>
              </div>
              <p
                id={'composition-status'}
                className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground min-h-[2.8em]'}
                role={'status'}
              />
              <div className={'row flex items-center justify-between gap-[16px]'}>
                <Button variant="ghost" id={'cancel-appearance'} className={'secondary whitespace-nowrap'}>
                  {__companionText(($) => $['companion-cancel-preview'])}
                </Button>
                <Button variant="ghost" id={'apply-appearance'} className={'primary whitespace-nowrap'}>
                  {__companionText(($) => $['companion-apply-appearance'])}
                </Button>
              </div>
              <Label className={'range-label'}>
                {__companionText(($) => $['companion-character-display-area'])}
                <output id={'height-label'} />
                <Input id={'height'} type={'range'} min={'220'} max={'600'} step={'10'} />
              </Label>
              <div className={'switch-row flex flex-wrap gap-[12px_28px]'}>
                <Label>
                  <Input id={'walking'} type={'checkbox'} />
                  {__companionText(($) => $['companion-walk-slowly-across-the-desktop'])}
                </Label>
              </div>
              <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                {__companionText(
                  ($) =>
                    $[
                      'companion-drag-down-against-the-bottom-edge-to-sit-and-lift-upward-to-stand-continued-dragging-against-the-top-or-sides-produces-a-gentle-rebound-free-movement-resumes-after-about-one-minute-sitting-is-a-pose-and-allows-chat-and-interaction-rest-starts-sleep-screen-edges-follow-the-visible-character-outline-so-transparent-margins-may-leave-the-screen-walking-uses-the-original-artwork-with-a-slight-sway-separate-steps-and-turns-are-not-yet-drawn'
                    ],
                )}
              </p>
              <Button variant="ghost" data-action={'sitChat'}>
                {__companionText(($) => $['companion-sit-and-chat-stay-awake'])}
              </Button>
            </div>
            <div
              className={
                'interaction-preview game-frame sticky top-[100px] h-[min(68vh,680px)] min-h-[405px] self-start shadow-none'
              }
            >
              <canvas
                id={'interaction-portrait'}
                tabIndex={0}
                aria-label={__companionText(
                  ($) => $['companion-bunji-interaction-preview-press-enter-to-interact-with-the-head'],
                )}
              />
              <div className={'preview-status'} id={'appearance-status'} />
            </div>
          </div>
          <div
            className={
              'settings-card part-card mt-[18px] bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[20px] mb-[16px]'
            }
          >
            <div className={'part-card-heading'}>
              <h2>{__companionText(($) => $['companion-choose-a-body-part'])}</h2>
              <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                {__companionText(
                  ($) =>
                    $['companion-you-can-also-click-the-artwork-directly-transparent-areas-do-not-trigger-interaction'],
                )}
              </p>
            </div>
            <InteractionParts />
            <p
              id={'interaction-feedback'}
              className={'interaction-response mt-[12px] min-h-[27px] text-foreground'}
              role={'status'}
            />
            <details className={'inline-help'}>
              <summary>{__companionText(($) => $['companion-view-dialogue-library-and-interaction-help'])}</summary>
              <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                {__companionText(
                  ($) =>
                    $[
                      'companion-standing-and-sitting-positions-are-configured-separately-only-parts-available-in-the-current-pose-are-shown'
                    ],
                )}
              </p>
              <p
                id={'touch-library-status'}
                className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
                role={'status'}
              />
            </details>
          </div>
        </section>
        <section id={'library'} className="page platform-enter m-auto" hidden>
          <header className={'library-heading'}>
            <div>
              <div className={'eyebrow'}>{'BUNJI / DIALOGUE'}</div>
              <h1>{__companionText(($) => $['companion-touch-and-edge-dialogue'])}</h1>
              <p>{__companionText(($) => $['companion-leave-a-familiar-response-for-each-touch'])}</p>
            </div>
            <span className={'page-badge'}>
              {__companionText(($) => $['companion-edit-locally-changes-apply-immediately'])}
            </span>
          </header>
          <div
            className={
              'settings-card library-local border-l-[3px] border-l-border bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[20px] mb-[16px]'
            }
          >
            <div className={'editor-heading'}>
              <h2>{__companionText(($) => $['companion-daily-dialogue-editor'])}</h2>
              <span className={'page-badge'}>{__companionText(($) => $['companion-no-api-call'])}</span>
            </div>
            <div className={'local-editor-layout'}>
              <div className={'local-editor-selection'}>
                <h3>{__companionText(($) => $['companion-choose-interaction'])}</h3>
                <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                  {__companionText(($) => $['companion-choose-a-category-then-the-body-part-or-event-to-edit'])}
                </p>
                <Label>
                  {__companionText(($) => $['companion-interaction-category'])}
                  <NativeSelect id={'library-local-scope'}>
                    <option value={'body'}>{__companionText(($) => $['companion-body-touch-per-outfit'])}</option>
                    <option value={'edge'}>
                      {__companionText(($) => $['companion-screen-edge-interaction-shared-by-all-outfits'])}
                    </option>
                  </NativeSelect>
                </Label>
                <Label id={'library-local-combo-wrap'}>
                  {__companionText(($) => $['companion-pose-outfit-combination'])}
                  <LibrarySelect name="local-combo" />
                </Label>
                <Label>
                  {__companionText(($) => $['companion-body-part-screen-event'])}
                  <LibrarySelect name="local-part" />
                </Label>
                <details className={'inline-help'}>
                  <summary>{__companionText(($) => $['companion-how-is-dialogue-used'])}</summary>
                  <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                    {__companionText(
                      ($) =>
                        $[
                          'companion-body-touch-dialogue-is-configured-per-pose-and-outfit-screen-edge-interactions-are-shared-across-outfits-headwear-and-front-back-views-saved-lines-are-used-immediately-without-enabling-daily-generation-responses-for-sleep-fatigue-hunger-and-repeated-touches-still-take-priority'
                        ],
                    )}
                  </p>
                  <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                    {__companionText(
                      ($) =>
                        $[
                          'companion-edge-events-include-sitting-standing-continued-downward-pressure-while-seated-and-pressure-against-the-top-left-or-right-edge-during-one-continuous-drag-from-standing-to-sitting-the-sitting-line-remains-in-use-releasing-and-dragging-down-again-uses-the-seated-pressure-line-for-other-directions-the-last-newly-triggered-event-applies-the-character-speaks-on-release-and-does-not-interrupt-chat'
                        ],
                    )}
                  </p>
                </details>
              </div>
              <div className={'local-editor-writing'}>
                <div className={'editor-label'}>
                  <Label htmlFor={'library-local-text'}>
                    {__companionText(($) => $['companion-rotating-dialogue'])}
                  </Label>
                  <span>
                    {__companionText(($) => $['companion-one-line-per-entry-up-to-30-lines-500-characters-each'])}
                  </span>
                </div>
                <Textarea
                  className="field-sizing-fixed min-h-0"
                  id={'library-local-text'}
                  aria-label={__companionText(($) => $['companion-daily-rotating-dialogue'])}
                  rows={9}
                  spellCheck={'false'}
                  placeholder={
                    generic
                      ? text(($) => $['panel-write-s-responses-here-one-per-line'], { name })
                      : __companionText(($) => $['companion-write-bunji-s-responses-here-one-per-line'])
                  }
                />
                <div className={'library-tools flex gap-[8px] items-center flex-wrap m-[12px_0]'}>
                  <Button variant="ghost" id={'library-local-save'} className={'primary'}>
                    {__companionText(($) => $['companion-save-these-lines'])}
                  </Button>
                  <Button variant="ghost" id={'library-local-reset'}>
                    {__companionText(($) => $['companion-restore-defaults-for-this-item'])}
                  </Button>
                  <span
                    id={'library-local-status'}
                    className="text-[12px] text-foreground [overflow-wrap:anywhere]"
                    role={'status'}
                    aria-live={'polite'}
                  />
                </div>
              </div>
            </div>
          </div>
          <details
            id={'library-manager'}
            className={
              'settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[18px]! mt-[16px] mb-[16px]'
            }
          >
            <summary>
              <span>
                <b>{__companionText(($) => $['companion-daily-interaction-dialogue'])}</b>
                <small>
                  {__companionText(
                    ($) => $['companion-candidates-are-available-for-interaction-save-favorites-to-the-local-library'],
                  )}
                </small>
              </span>
              <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
                {__companionText(($) => $['companion-manage'])}
              </i>
            </summary>
            <div className={'settings-content border-t border-border p-[15px_16px_16px]'}>
              <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                {__companionText(
                  ($) =>
                    $[
                      'companion-daily-generation-is-off-by-default-once-enabled-and-saved-it-requests-the-configured-chat-model-while-the-app-runs-it-checks-at-local-midnight-on-launch-or-unlock-it-only-catches-up-for-today-and-never-repeats-completed-batches-candidates-use-the-established-premise-of-lovers-living-together-they-can-be-used-immediately-alongside-saved-lines-save-favorites-to-the-local-library-unsaved-candidates-are-cleared-the-next-day-saved-lines-remain-and-special-lines-trigger-only-once-globally-touch-and-edge-interactions-do-not-call-the-api-immediately'
                    ],
                )}
              </p>
              <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                {__companionText(
                  ($) =>
                    $[
                      'companion-edge-interactions-use-their-own-generation-settings-and-are-not-repeated-per-outfit-only-body-touches-require-pose-and-outfit-combinations-each-item-allows-0-10-lines-per-day-0-disables-generation-review-request-volume-and-the-token-budget-before-saving-once-today-s-plan-exists-new-quotas-start-tomorrow-and-completed-batches-are-not-rerun-turning-the-switch-off-immediately-stops-unfinished-generation-model-input-is-charged-separately-actual-costs-depend-on-the-provider'
                    ],
                )}
              </p>
              <p
                id={'library-progress'}
                className="text-[12px] text-foreground [overflow-wrap:anywhere]"
                role={'status'}
                aria-live={'polite'}
              />
              <details className={'library-config p-[12px] border border-border m-[14px_0] bg-card'} open>
                <summary>
                  {__companionText(($) => $['companion-body-parts-edge-events-generation-scope-and-daily-count'])}
                </summary>
                <Label className={'check'}>
                  <Input id={'library-enabled'} type={'checkbox'} />
                  {__companionText(
                    ($) => $['companion-enable-daily-generation-uses-the-saved-api-and-may-incur-charges'],
                  )}
                </Label>
                <LibraryCombos />
                <p
                  id={'library-estimate'}
                  className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
                />
                <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                  {__companionText(
                    ($) =>
                      $[
                        'companion-each-body-part-or-event-allows-0-10-lines-per-day-new-edge-events-default-to-0-and-add-no-automatic-cost-0-disables-generation-the-total-limit-is-200-lines-per-day-each-batch-allows-up-to-6-lines-and-2048-output-tokens-billing-also-includes-the-character-prompt-only-selected-combinations-are-generated-adult-combinations-use-the-existing-setting'
                      ],
                  )}
                </p>
                <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                  {__companionText(
                    ($) =>
                      $[
                        'companion-after-today-s-plan-starts-changes-to-combinations-and-counts-take-effect-tomorrow-duplicate-or-missing-candidates-are-not-automatically-replaced-on-failure-generation-pauses-continuing-retries-only-failed-and-unfinished-batches-changing-character-settings-pauses-today-s-generation-and-uses-the-new-settings-tomorrow'
                      ],
                  )}
                </p>
                <Button variant="ghost" id={'library-save'} className={'primary'}>
                  {__companionText(($) => $['companion-save-daily-settings'])}
                </Button>
              </details>
              <div className={'library-tools flex gap-[8px] items-center flex-wrap m-[12px_0]'}>
                <Button variant="ghost" id={'library-generate'}>
                  {__companionText(($) => $['companion-generate-today-s-candidates-continue-failed-batches'])}
                </Button>
                <Button variant="ghost" id={'library-refresh'} className={'text-button'}>
                  {__companionText(($) => $['companion-refresh'])}
                </Button>
              </div>
              <div
                className={
                  'library-filters grid gap-[8px] pt-[10px] border-t border-border grid-cols-[1fr_2fr_1fr_1fr]'
                }
              >
                <Label>
                  {__companionText(($) => $['companion-view'])}
                  <NativeSelect id={'library-view'}>
                    <option value={'drafts'}>{__companionText(($) => $['companion-today-s-candidates'])}</option>
                    <option value={'retained'}>{__companionText(($) => $['companion-saved-dialogue'])}</option>
                  </NativeSelect>
                </Label>
                <Label>
                  {__companionText(($) => $['companion-combination'])}
                  <LibrarySelect
                    name="filter-combo"
                    placeholder={__companionText(($) => $['companion-all-combinations'])}
                  />
                </Label>
                <Label>
                  {__companionText(($) => $['companion-body-part-event'])}
                  <LibrarySelect
                    name="filter-part"
                    placeholder={__companionText(($) => $['companion-all-body-parts-events'])}
                  />
                </Label>
                <Label>
                  {__companionText(($) => $['companion-category'])}
                  <NativeSelect id={'library-filter-category'}>
                    <option value={''}>{__companionText(($) => $['companion-all-categories'])}</option>
                    <option value={'normal'}>{__companionText(($) => $['companion-daily-rotation'])}</option>
                    <option value={'special'}>{__companionText(($) => $['companion-special-dialogue'])}</option>
                  </NativeSelect>
                </Label>
              </div>
              <div className={'library-tools flex gap-[8px] items-center flex-wrap m-[12px_0]'}>
                <Label className={'check'}>
                  <Input id={'library-select-all'} type={'checkbox'} />
                  {__companionText(($) => $['companion-select-this-page'])}
                </Label>
                <span id={'library-selected'} className="text-[11px] text-foreground" />
                <Button variant="ghost" data-library-action={'normal'}>
                  {__companionText(($) => $['companion-save-as-daily'])}
                </Button>
                <Button variant="ghost" data-library-action={'special'}>
                  {__companionText(($) => $['companion-save-as-special-once-only'])}
                </Button>
                <Button variant="ghost" data-library-action={'discard'}>
                  {__companionText(($) => $['companion-discard-candidates'])}
                </Button>
                <Button variant="ghost" data-library-action={'delete'} hidden>
                  {__companionText(($) => $['companion-delete-saved-lines'])}
                </Button>
              </div>
              <LibraryRows />
              <div className={'library-tools flex gap-[8px] items-center flex-wrap m-[12px_0]'}>
                <Button variant="ghost" id={'library-prev'}>
                  {__companionText(($) => $['companion-previous-page'])}
                </Button>
                <span id={'library-page'} className="text-[11px] text-foreground" role={'status'} />
                <Button variant="ghost" id={'library-next'}>
                  {__companionText(($) => $['companion-next-page'])}
                </Button>
              </div>
            </div>
          </details>
        </section>
        <section id={'settings'} className="page platform-enter m-auto" hidden>
          <header className={'settings-head flex justify-between gap-[20px] mb-[14px] items-end'}>
            <div>
              <div className={'eyebrow'}>{'BUNJI / OPTIONS'}</div>
              <h1>{__companionText(($) => $['companion-preferences'])}</h1>
              <p>
                {__companionText(
                  ($) => $['companion-arrange-every-detail-of-your-companionship-according-to-your-habits'],
                )}
              </p>
            </div>
            <span
              className={
                'settings-head-note p-[5px_10px] whitespace-nowrap text-[11px] text-foreground border border-border'
              }
            >
              {__companionText(($) => $['companion-stored-locally'])}
            </span>
          </header>
          <div className={'settings-workspace'}>
            <ScrollArea
              className="settings-jump flex flex-wrap gap-[5px] mb-[12px]"
              viewport={{ className: 'overscroll-contain' }}
            >
              <nav aria-label={__companionText(($) => $['companion-settings-categories'])}>
                <span className={'settings-nav-caption'}>
                  {__companionText(($) => $['companion-daily-life-and-appearance'])}
                </span>
                <a href={'#desktop-options'} aria-current={'location'}>
                  {__companionText(($) => $['companion-desktop-interaction'])}
                </a>
                <a href={'#voice-options'}>{__companionText(($) => $['companion-sound-settings'])}</a>
                <a href={'#appearance-options'}>{__companionText(($) => $['companion-appearance-and-routine'])}</a>
                <a href={'#character-options'}>
                  {__companionText(($) => $['companion-character-relationship-settings'])}
                </a>
                <span className={'settings-nav-caption'}>
                  {__companionText(($) => $['companion-connection-and-companionship'])}
                </span>
                <a href={'#chat-options'}>{__companionText(($) => $['companion-chat-api'])}</a>
                <a href={'#companion-options'}>{__companionText(($) => $['companion-character-presentation-api'])}</a>
                <a href={'#image-options'}>{__companionText(($) => $['companion-image-generation-api'])}</a>
                <a href={'#qq-options'}>{__companionText(($) => $['companion-qq-companion'])}</a>
                <Button variant="ghost" data-tab={'memory'} className={'text-button'}>
                  {__companionText(($) => $['companion-memory-summary-and-events'])}
                </Button>
                <Button variant="ghost" data-tab={'library'} className={'text-button'}>
                  {__companionText(($) => $['companion-edit-interactive-lines'])}
                </Button>
                <a href={'#worldbook-options'}>{__companionText(($) => $['companion-worldbook'])}</a>
              </nav>
            </ScrollArea>
            <div className={'settings-sections'}>
              <details
                className={
                  'settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]'
                }
                id={'character-package-options'}
                hidden
                inert
              >
                <summary>
                  <span>
                    <b>{__companionText(($) => $['companion-desktop-companions-and-resource-packs'])}</b>
                    <small>
                      {__companionText(($) => $['companion-import-characters-add-outfits-and-switch-companions'])}
                    </small>
                  </span>
                  <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
                    {__companionText(($) => $['companion-expand'])}
                  </i>
                </summary>
                <div className={'settings-content border-t border-border p-[15px_16px_16px]'}>
                  <CharacterLibrary compact />
                </div>
              </details>
              <details
                className={
                  'settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]'
                }
                id={'desktop-options'}
                open
              >
                <summary>
                  <span>
                    <b>{__companionText(($) => $['companion-desktop-interaction'])}</b>
                    <small>{__companionText(($) => $['companion-position-mouse-and-companion-rhythm'])}</small>
                  </span>
                  <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
                    {__companionText(($) => $['companion-expand'])}
                  </i>
                </summary>
                <div className={'settings-content border-t border-border p-[15px_16px_16px]'}>
                  <Label>
                    {__companionText(($) => $['companion-edge-peek-angle'])}
                    <NativeSelect id={'edgePeekMode'}>
                      <option value={'horizontal'}>{__companionText(($) => $['companion-horizontal-0'])}</option>
                      <option value={'upward'}>
                        {__companionText(($) => $['companion-gentle-tilt-body-tilted-15'])}
                      </option>
                    </NativeSelect>
                  </Label>
                  <Label>
                    {__companionText(($) => $['companion-custom-cursor-size'])}
                    <output id={'cursor-scale-label'} htmlFor={'cursorScale'}>
                      {'100%'}
                    </output>
                    <Input id={'cursorScale'} type={'range'} min={'50'} max={'200'} step={'1'} defaultValue={'100'} />
                  </Label>
                  <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                    {__companionText(
                      ($) =>
                        $[
                          'companion-adjust-the-hand-cursor-size-on-hover-and-while-holding-this-applies-to-desktop-and-scene-interactions'
                        ],
                    )}
                  </p>
                  <div className={'switch-row compact-switches mb-[13px] gap-[8px_18px] flex flex-wrap'}>
                    <Label>
                      <Input id={'lockPosition'} type={'checkbox'} />
                      {__companionText(($) => $['companion-lock-position'])}
                    </Label>
                    <Label>
                      <Input id={'lockSize'} type={'checkbox'} />
                      {__companionText(($) => $['companion-lock-size'])}
                    </Label>
                    <Label>
                      <Input id={'alwaysOnTop'} type={'checkbox'} />
                      {__companionText(($) => $['companion-always-on-top'])}
                    </Label>
                    <Label>
                      <Input id={'toolbarAutoHide'} type={'checkbox'} />
                      {__companionText(($) => $['companion-show-toolbar-on-hover'])}
                    </Label>
                  </div>
                  <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
                    <Label>
                      {__companionText(($) => $['companion-active-display'])}
                      <NativeSelect id={'displayId'}>
                        <WindowOptions
                          id="displayId"
                          fallback={
                            <>
                              {' '}
                              <option value={'auto'}>
                                {__companionText(($) => $['companion-follow-current-location'])}
                              </option>{' '}
                            </>
                          }
                        />
                      </NativeSelect>
                    </Label>
                    <Label>
                      {__companionText(($) => $['companion-movement-area'])}
                      <NativeSelect id={'activityArea'}>
                        <option value={'screen'}>
                          {__companionText(($) => $['companion-current-display-work-area'])}
                        </option>
                        <option value={'bottom'}>{__companionText(($) => $['companion-bottom-edge-of-screen'])}</option>
                        <option value={'nearby'}>{__companionText(($) => $['companion-near-placed-position'])}</option>
                      </NativeSelect>
                    </Label>
                  </div>
                  <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
                    <Label>
                      {__companionText(($) => $['companion-companionship-mode'])}
                      <NativeSelect id={'behaviorMode'}>
                        <option value={'fixed'}>{__companionText(($) => $['companion-fixed-pose'])}</option>
                        <option value={'free'}>{__companionText(($) => $['companion-free-movement'])}</option>
                      </NativeSelect>
                    </Label>
                    <Label>
                      {__companionText(($) => $['companion-care-intensity'])}
                      <NativeSelect id={'careMode'}>
                        <option value={'light'}>{__companionText(($) => $['companion-light-care'])}</option>
                        <option value={'standard'}>{__companionText(($) => $['companion-standard-care'])}</option>
                      </NativeSelect>
                    </Label>
                  </div>
                  <div className={'switch-row compact-switches mb-[13px] gap-[8px_18px] flex flex-wrap'}>
                    <Label>
                      <Input id={'focusMode'} type={'checkbox'} />
                      {__companionText(($) => $['companion-focus-mode'])}
                    </Label>
                    <Label>
                      <Input id={'clickThrough'} type={'checkbox'} />
                      {__companionText(($) => $['companion-click-through'])}
                    </Label>
                    <Label>
                      <Input id={'startPanel'} type={'checkbox'} />
                      {__companionText(($) => $['companion-open-notes-on-startup'])}
                    </Label>
                    <Label>
                      <Input id={'proactive'} type={'checkbox'} />
                      {__companionText(($) => $['companion-occasionally-speak-first'])}
                    </Label>
                  </div>
                  <p
                    className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
                    id={'desktop-status'}
                    role={'status'}
                  />
                  <p className={'settings-tip m-[9px_0_0] text-foreground text-[10px]'}>
                    {__companionText(
                      ($) =>
                        $[
                          'companion-shortcuts-ctrl-alt-h-hide-ctrl-alt-c-quick-chat-ctrl-alt-f-focus-ctrl-alt-r-normal-appearance'
                        ],
                    )}
                  </p>
                </div>
              </details>
              <details
                className={
                  'settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]'
                }
                id={'voice-options'}
              >
                <summary>
                  <span>
                    <b>{__companionText(($) => $['companion-sound-settings'])}</b>
                    <small>{__companionText(($) => $['companion-original-voice-clips-and-volume'])}</small>
                  </span>
                  <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
                    {__companionText(($) => $['companion-expand'])}
                  </i>
                </summary>
                <div className={'settings-content border-t border-border p-[15px_16px_16px]'}>
                  <Label className={'check'}>
                    <Input id={'voiceSound'} type={'checkbox'} />
                    {__companionText(($) => $['companion-play-original-voice-clips-while-speaking-or-hugging'])}
                  </Label>
                  <Label>
                    {__companionText(($) => $['companion-volume'])}
                    <output id={'voice-volume-label'} htmlFor={'voiceVolume'}>
                      {'45%'}
                    </output>
                    <Input id={'voiceVolume'} type={'range'} min={'0'} max={'100'} step={'1'} defaultValue={'45'} />
                  </Label>
                  <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                    {generic
                      ? text(
                          pack?.presentation?.voice
                            ? ($) => $['panel-play-short-voice-sounds-from-this-character-package-in-time-with-speech']
                            : ($) => $['panel-this-character-package-does-not-provide-short-voice-sounds'],
                        )
                      : __companionText(
                          ($) =>
                            $[
                              'companion-play-bunji-s-short-voice-effects-from-the-game-in-time-with-speech-and-expressions-they-stop-during-pauses-when-hidden-or-when-paused-they-can-also-be-triggered-from-daily-interaction-and-the-desktop-context-menu'
                            ],
                        )}
                  </p>
                </div>
              </details>
              <details
                className={
                  'settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]'
                }
                id={'appearance-options'}
              >
                <summary>
                  <span>
                    <b>{__companionText(($) => $['companion-appearance-and-routine'])}</b>
                    <small>{__companionText(($) => $['companion-adult-assets-and-sleep-schedule'])}</small>
                  </span>
                  <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
                    {__companionText(($) => $['companion-expand'])}
                  </i>
                </summary>
                <div className={'settings-content border-t border-border p-[15px_16px_16px]'}>
                  <div
                    className={
                      'settings-subcard adult-card m-[0_0_10px] p-[11px_12px] border border-border bg-secondary'
                    }
                    id={'adult-options'}
                  >
                    <h2>{__companionText(($) => $['companion-adult-assets'])}</h2>
                    <Label className={'check'}>
                      <Input id={'adultMode'} type={'checkbox'} />
                      {__companionText(($) => $['companion-i-have-confirmed-that-this-is-for-private-use-only'])}
                    </Label>
                    <Label className={'check'}>
                      <Input id={'adultAuto'} type={'checkbox'} disabled />
                      {__companionText(($) => $['companion-automatic-partial-undress-temporarily-disabled'])}
                    </Label>
                    <Button variant="ghost" id={'normal-appearance'} className={'text-button'}>
                      {__companionText(($) => $['companion-restore-normal-appearance'])}
                    </Button>
                    <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                      {__companionText(
                        ($) =>
                          $[
                            'companion-the-work-outfit-is-selected-only-at-startup-manual-outfit-changes-are-kept-while-running-private-outfits-may-be-selected-manually-outfit-changes-in-chat-require-an-actual-action-and-enabled-assets-a-safe-fallback-still-applies-when-adult-assets-are-turned-off'
                          ],
                      )}
                    </p>
                  </div>
                  <div className={'settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary'}>
                    <h2>{__companionText(($) => $['companion-character-presentation'])}</h2>
                    <Label className={'check'}>
                      <Input id={'sceneAutoBody'} type={'checkbox'} />
                      {__companionText(($) => $['companion-also-plan-body-state-and-substate'])}
                    </Label>
                    <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                      {__companionText(
                        ($) =>
                          $[
                            'companion-changes-progress-with-the-conversation-outfit-and-location-changes-follow-actual-actions-pause-or-choose-manually-in-a-scene-private-combinations-use-the-existing-asset-setting'
                          ],
                      )}
                    </p>
                  </div>
                  <div
                    className={'settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary'}
                    id={'schedule-options'}
                  >
                    <h2>{__companionText(($) => $['companion-rest-and-routine'])}</h2>
                    <div className={'switch-row flex flex-wrap gap-[12px_28px]'}>
                      <Label>
                        <Input id={'autoSleep'} type={'checkbox'} />
                        {__companionText(($) => $['companion-rest-automatically-at-the-scheduled-time'])}
                      </Label>
                      <Label>
                        {__companionText(($) => $['companion-sleep'])}
                        <NativeSelect id={'sleepStart'}>{hours}</NativeSelect>
                      </Label>
                      <Label>
                        {__companionText(($) => $['companion-wake'])}
                        <NativeSelect id={'sleepEnd'}>{hours}</NativeSelect>
                      </Label>
                    </div>
                    <Button variant="ghost" className={'text-button'} data-action={'schedule'}>
                      {__companionText(($) => $['companion-resume-routine'])}
                    </Button>
                  </div>
                  <div
                    className={'settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary'}
                    id={'pack-options'}
                    hidden
                    inert
                  >
                    <div className={'row flex items-center justify-between gap-[16px]'}>
                      <div>
                        <h2>{__companionText(($) => $['companion-action-asset-pack'])}</h2>
                        <p
                          id={'pack-status'}
                          className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
                        >
                          {__companionText(($) => $['companion-not-imported-yet'])}
                        </p>
                      </div>
                      <Button variant="ghost" id={'import-pack'} className={'secondary'}>
                        {__companionText(($) => $['companion-import'])}
                      </Button>
                    </div>
                    <Label>
                      {__companionText(($) => $['companion-display-mode'])}
                      <NativeSelect id={'mode'}>
                        <option value={'original'}>{__companionText(($) => $['companion-original-artwork'])}</option>
                        <option value={'custom'} disabled>
                          {__companionText(($) => $['companion-custom-chibi'])}
                        </option>
                      </NativeSelect>
                    </Label>
                  </div>
                </div>
              </details>
              <div
                className={
                  generic
                    ? undefined
                    : 'settings-card bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[20px] mb-[16px]'
                }
                id={'character-options'}
              >
                {generic ? (
                  <CharacterPreferences generic name={name} />
                ) : (
                  <>
                    <h2>{__companionText(($) => $['companion-bunji-s-relationship-settings'])}</h2>
                    <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                      {__companionText(
                        ($) =>
                          $[
                            'companion-address-story-state-speech-style-and-relationship-notes-are-now-grouped-under-bunji'
                          ],
                      )}
                    </p>
                    <Button variant="ghost" type="button" data-bunji-target="settings">
                      {__companionText(($) => $['companion-open-bunji-relationship-settings'])}
                    </Button>
                  </>
                )}
              </div>
              <details
                className={
                  'settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]'
                }
                id={'chat-options'}
              >
                <summary>
                  <span>
                    <b>{__companionText(($) => $['companion-text-chat'])}</b>
                    <small>{__companionText(($) => $['companion-api-model-and-local-key'])}</small>
                  </span>
                  <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
                    {__companionText(($) => $['companion-expand'])}
                  </i>
                </summary>
                <form id={'ai-form'} className={'settings-content settings-form border-t border-border p-[15px_16px]'}>
                  <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                    {__companionText(
                      ($) =>
                        $[
                          'companion-use-a-chat-completions-compatible-service-or-local-model-only-the-last-six-turns-and-a-concise-character-profile-are-sent'
                        ],
                    )}
                  </p>
                  <Label>
                    {__companionText(($) => $['companion-api-base-url'])}
                    <Input
                      id={'baseUrl'}
                      type={'url'}
                      placeholder={__companionText(($) => $['companion-https-your-service-address-v1'])}
                      maxLength={500}
                      autoComplete={'off'}
                    />
                  </Label>
                  <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
                    <Label>
                      {__companionText(($) => $['companion-model-name'])}
                      <Input
                        id={'model'}
                        type={'text'}
                        placeholder={__companionText(($) => $['companion-model-id-provided-by-the-service-provider'])}
                        maxLength={500}
                      />
                    </Label>
                    <Label>
                      {__companionText(($) => $['companion-api-key-label'])}
                      <Input
                        id={'apiKey'}
                        type={'password'}
                        placeholder={__companionText(($) => $['companion-leave-blank-to-retain-the-existing-key'])}
                        maxLength={4000}
                        autoComplete={'off'}
                      />
                    </Label>
                  </div>
                  <p
                    id={'key-status'}
                    className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
                  >
                    {__companionText(($) => $['companion-no-key-saved-a-local-api-may-not-require-one'])}
                  </p>
                  <Label>
                    {__companionText(($) => $['companion-dialogue-maximum-output-tokens'])}
                    <Input
                      id={'maxOutputTokens'}
                      type={'number'}
                      min={'1'}
                      step={'1'}
                      list={'chat-token-options'}
                      required
                    />
                  </Label>
                  <datalist id={'chat-token-options'}>
                    <option value={'512'} />
                    <option value={'1024'} />
                    <option value={'2048'} />
                    <option value={'4096'} />
                    <option value={'8192'} />
                    <option value={'20000'} />
                  </datalist>
                  <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                    {__companionText(
                      ($) =>
                        $[
                          'companion-enter-any-positive-integer-the-default-is-20000-and-changes-apply-after-saving-the-app-imposes-no-fixed-maximum-supported-limits-depend-on-the-model-provider-short-chats-normally-reserve-512-tokens-explanations-1024-and-complex-questions-or-models-named-deepseek-reason-or-thinking-may-reserve-up-to-your-limit-usage-never-exceeds-your-limit-and-need-not-use-it-all-some-providers-count-reasoning-tokens-so-a-higher-limit-may-increase-cost-and-wait-time-no-extra-classification-request-or-automatic-retry-is-made-desktop-chat-qq-replies-and-proactive-care-share-this-setting-planning-has-a-separate-limit-under-long-term-companionship-mood-and-expression-planning'
                        ],
                    )}
                  </p>
                  <Label>
                    {__companionText(($) => $['companion-qq-image-understanding'])}
                    <NativeSelect id={'vision'}>
                      <option value={'unknown'}>
                        {__companionText(($) => $['companion-unverified-images-are-not-uploaded-by-default'])}
                      </option>
                      <option value={'unsupported'}>
                        {__companionText(($) => $['companion-images-unsupported-text-and-emoji-names-only'])}
                      </option>
                      <option value={'supported'}>
                        {__companionText(($) => $['companion-enable-image-understanding-model-must-support-vision'])}
                      </option>
                    </NativeSelect>
                  </Label>
                  <p
                    id={'vision-status'}
                    className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
                    role={'status'}
                  >
                    {__companionText(
                      ($) =>
                        $[
                          'companion-image-understanding-is-unverified-a-successful-text-connection-test-does-not-confirm-image-support'
                        ],
                    )}
                  </p>
                  <div className={'api-probe-actions flex flex-wrap items-center gap-[8px] m-[10px_0]'}>
                    <Button variant="ghost" id={'test-vision'} type={'button'} className={'secondary'}>
                      {__companionText(($) => $['companion-test-image-understanding'])}
                    </Button>
                    <span className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                      {__companionText(
                        ($) =>
                          $[
                            'companion-a-manual-test-uploads-a-locally-generated-color-sample-uses-up-to-2048-output-tokens-including-any-reasoning-tokens-counted-by-the-provider-waits-up-to-60-seconds-and-may-incur-a-charge-it-does-not-retry-automatically-use-qq-images-or-write-to-chat-once-enabled-still-images-from-the-linked-player-are-sent-to-the-current-model-up-to-3-images-per-message-and-4-mb-each-up-to-3-gif-frames-are-sampled-locally-and-combined-into-one-image-the-model-sees-only-those-sampled-frames'
                          ],
                      )}
                    </span>
                  </div>
                  <div className={'api-probe-actions flex flex-wrap items-center gap-[8px] m-[10px_0]'}>
                    <Button variant="ghost" id={'fetch-models'} type={'button'} className={'secondary'}>
                      {__companionText(($) => $['companion-find-available-models'])}
                    </Button>
                    <Button variant="ghost" id={'test-api'} type={'button'} className={'secondary'}>
                      {__companionText(($) => $['companion-test-api'])}
                    </Button>
                    <span className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                      {__companionText(
                        ($) =>
                          $[
                            'companion-the-test-sends-a-very-short-request-may-incur-a-small-charge-and-is-not-saved-to-chat-history'
                          ],
                      )}
                    </span>
                  </div>
                  <Label id={'model-picker-row'} hidden>
                    {__companionText(($) => $['companion-models-found'])}
                    <NativeSelect id={'model-picker'}>
                      <WindowOptions
                        id="model-picker"
                        fallback={
                          <>
                            {' '}
                            <option value={''}>
                              {__companionText(($) => $['companion-select-a-model-to-fill-its-name'])}
                            </option>{' '}
                          </>
                        }
                      />
                    </NativeSelect>
                  </Label>
                  <p
                    id={'api-probe-status'}
                    className={
                      'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground border-l-2 border-border pl-[10px] [overflow-wrap:anywhere]'
                    }
                    role={'status'}
                    aria-live={'polite'}
                  >
                    {__companionText(
                      ($) =>
                        $[
                          'companion-uses-the-entered-url-and-key-if-the-key-is-blank-the-saved-key-for-the-same-service-is-used-searching-and-testing-do-not-save-settings-automatically'
                        ],
                    )}
                  </p>
                  <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                    {__companionText(($) => $['companion-character-speech-style-and-relationship-notes-have-moved-to'])}
                    <Button
                      variant="ghost"
                      type={'button'}
                      className={'text-button'}
                      data-bunji-target={generic ? undefined : 'settings'}
                      data-settings-target={generic ? '#character-options' : undefined}
                    >
                      {generic
                        ? text(($) => $['panel-companionship-settings'])
                        : __companionText(($) => $['companion-bunji-relationship-settings'])}
                    </Button>
                    {__companionText(($) => $['companion-api-configuration-and-model-behavior-prompts-are-saved-here'])}
                  </p>
                  <PromptEditor role="dialogue" />
                  <div className={'row flex items-center justify-between gap-[16px]'}>
                    <Button variant="ghost" type={'button'} id={'clear-key'} className={'text-button'}>
                      {__companionText(($) => $['companion-remove-saved-key'])}
                    </Button>
                    <Button variant="ghost" className={'primary'} type={'submit'}>
                      {__companionText(($) => $['companion-save-chat-settings'])}
                    </Button>
                  </div>
                </form>
              </details>
              <CompanionPresentation />
              <ImageSettingsPanel />
              <QqSettingsPanel />
              <p className={'footnote text-[10px] leading-[1.9] text-muted-foreground mt-[15px]'}>
                {'个人使用原型 · 角色美术来自本地示例作品游戏文件'}
              </p>
            </div>
          </div>
          <WorldbookPanel />
          <BackupPanel />
        </section>
        <section id={'memory'} className="page platform-enter m-auto" hidden>
          <header className={'settings-head flex justify-between gap-[20px] mb-[14px] items-end'}>
            <div>
              <div className={'eyebrow'}>{'BUNJI / MEMORY'}</div>
              <h1>{__companionText(($) => $['companion-memory-summary'])}</h1>
              <p>{__companionText(($) => $['companion-remember-the-things-you-shared-and-the-days-ahead'])}</p>
            </div>
            <span
              className={
                'settings-head-note p-[5px_10px] whitespace-nowrap text-[11px] text-foreground border border-border'
              }
            >
              {__companionText(($) => $['companion-memories-and-events-are-saved-locally'])}
            </span>
          </header>
          <div className={'settings-workspace'}>
            <ScrollArea
              className="settings-jump memory-jump flex flex-wrap gap-[5px] mb-[12px]"
              viewport={{ className: 'overscroll-contain' }}
            >
              <nav aria-label={__companionText(($) => $['companion-memory-and-event-categories'])}>
                <span className={'settings-nav-caption'}>{__companionText(($) => $['companion-chat-memory'])}</span>
                <a href={'#memory-model-options'} aria-current={'location'}>
                  {__companionText(($) => $['companion-summary-model-and-automatic-organization'])}
                </a>
                <a href={'#memory-section'}>{__companionText(($) => $['companion-local-memory'])}</a>
                <span className={'settings-nav-caption'}>
                  {__companionText(($) => $['companion-schedule-and-reminders'])}
                </span>
                <a href={'#event-section'}>{__companionText(($) => $['companion-important-events-and-memos'])}</a>
              </nav>
            </ScrollArea>
            <CompanionMemory />
          </div>
        </section>
        <section
          id={'bunji'}
          className="page platform-enter m-auto scroll-mt-[calc(var(--panel-header-height,88px)_+_16px)]"
          hidden
        >
          <header className={'ba-header flex justify-between gap-[18px] mb-[18px] items-center'}>
            <div>
              <div className={'ba-kicker text-[10px] tracking-[2px] text-primary'}>{'BUNJI / CHARACTER ARCHIVE'}</div>
              <h1>{'示例角色'}</h1>
              <p>{__companionText(($) => $['companion-a-character-s-background-relationships-and-life-together'])}</p>
            </div>
            <span
              className={
                'ba-stamp p-[7px_12px] whitespace-nowrap border border-border text-[color:var(--ui-soft)] text-[11px]'
              }
            >
              {__companionText(($) => $['companion-original-material-local-settings'])}
            </span>
          </header>
          <div
            className={
              'ba-premise grid gap-[4px_14px] p-[13px_16px] bg-card grid-cols-[1fr_auto] border border-border border-l-[4px] border-l-primary'
            }
          >
            <b>{__companionText(($) => $['companion-current-desktop-character-settings'])}</b>
            <p id={'ba-premise-text'}>{'示例角色线结局后 · 恋人 · 同居中 · 尚未正式结婚'}</p>
            <Button variant="ghost" type={'button'} data-bunji-target={'settings'}>
              {__companionText(($) => $['companion-adjust-relationship-settings'])}
            </Button>
          </div>
          <Label className={'ba-search-label m-[17px_0_12px] text-muted-foreground block text-[11px] leading-none'}>
            {__companionText(($) => $['companion-search-archive'])}
            <Input
              id={'ba-search'}
              type={'search'}
              maxLength={100}
              placeholder={__companionText(($) => $['companion-character-setting-text-keywords-or-source-id'])}
              autoComplete={'off'}
            />
          </Label>
          <ArchiveNavigation />
          <p
            id={'ba-status'}
            className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
            role={'status'}
            aria-live={'polite'}
          >
            {__companionText(($) => $['companion-read-local-data-when-entering-for-the-first-time'])}
          </p>
          <div
            id={'ba-browser'}
            className={'ba-workspace grid grid-cols-[minmax(0,1fr)] gap-[18px] [align-items:start]'}
          >
            <ArchiveContent />
            <ArchiveDetail />
          </div>
          <div id={'ba-settings'} hidden>
            {!generic && <CharacterPreferences />}
          </div>
          <p
            className={
              'ba-footnote leading-[1.8] pt-[15px] border-t border-border text-muted-foreground text-[11px] mt-[23px]'
            }
          >
            {__companionText(
              ($) =>
                $[
                  'companion-document-edits-do-not-automatically-update-the-runtime-character-cards-and-the-fact-index-follow-their-existing-generation-and-consistency-checks-rebuild-or-restart-to-verify-changes-this-page-does-not-rebuild-the-index-or-hot-reload-it-original-material-may-include-complete-plots-and-special-branches'
                ],
            )}
          </p>
        </section>
        <section id={'logs'} className="page platform-enter m-auto" hidden>
          <header>
            <div className={'eyebrow'}>{'BUNJI / LOCAL DIAGNOSTICS'}</div>
            <h1>{__companionText(($) => $['companion-model-log'])}</h1>
            <p>
              {__companionText(
                ($) => $['companion-keep-the-status-of-each-generation-locally-from-mood-planning-to-the-final-reply'],
              )}
            </p>
          </header>
          <details
            id={'app-about'}
            className={
              'settings-card app-about bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[20px] mb-[16px]'
            }
          >
            <summary>
              <span>{__companionText(($) => $['companion-about'])}</span>
              <small>{__companionText(($) => $['companion-version-project-notice-and-component-licenses'])}</small>
            </summary>
            <div
              className={'about-content pt-[4px] [overflow-wrap:anywhere] select-text border-t border-border mt-[12px]'}
            >
              <h2>{'Desket'}</h2>
              <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                {'免费同人作品 · 制作：项目作者（b站同名）'}
              </p>
              <AboutVersion />
              <p
                id={'about-status'}
                className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
                role={'status'}
              >
                {__companionText(($) => $['companion-expand-to-load-version-and-component-information'])}
              </p>
              <Button variant="ghost" id={'about-retry'} type={'button'} hidden>
                {__companionText(($) => $['companion-reload'])}
              </Button>
              <section
                className={'about-announcement border-l-[3px] border-border bg-card mt-[16px] p-[1px_15px_8px]'}
                aria-labelledby={'about-announcement-title'}
              >
                <h3 id={'about-announcement-title'}>{__companionText(($) => $['companion-project-notice'])}</h3>
                <p>{'本作品为基于示例作品游戏作品的免费同人作品，所有资源版权均属于示例作品以及其作者。'}</p>
                <p>
                  {'本桌宠以及其示例作品的apk版本以及由 项目作者 制作（b站同名）（请不要再倒卖apk，有能力支持作者）。'}
                </p>
                <p>
                  {
                    '如果想支持一下本项目以及其余两个角色的桌宠版本（包括后续维护），大概可以支持一下爱发电（plus账号生成中）'
                  }
                </p>
              </section>
              <h3>{__companionText(($) => $['companion-release-notes'])}</h3>
              <AboutReleaseNotes />
              <h3>{__companionText(($) => $['companion-plugins-and-third-party-component-notices'])}</h3>
              <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                {__companionText(
                  ($) =>
                    $[
                      'companion-the-main-runtime-components-and-direct-dependencies-are-listed-below-their-copyrights-and-licenses-belong-to-their-respective-authors-expand-a-component-for-its-purpose-source-and-license-indirect-dependency-licenses-are-distributed-with-that-component-you-configure-model-services-yourself'
                    ],
                )}
              </p>
              <AboutComponents />
            </div>
          </details>
          <div
            className={'settings-card bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[20px] mb-[16px]'}
          >
            <div className={'model-log-tools grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-[18px]'}>
              <Label>
                {__companionText(($) => $['companion-log-detail-level'])}
                <NativeSelect id={'model-log-level'}>
                  <option value={'off'}>{__companionText(($) => $['companion-off-do-not-record-new-logs'])}</option>
                  <option value={'basic'}>
                    {__companionText(($) => $['companion-basic-status-duration-and-expression-diagnostics'])}
                  </option>
                  <option value={'detailed'}>
                    {__companionText(($) => $['companion-detailed-also-includes-length-limited-requests-and-replies'])}
                  </option>
                </NativeSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-view'])}
                <NativeSelect id={'model-log-filter'}>
                  <option value={'all'}>{__companionText(($) => $['companion-all-records'])}</option>
                  <option value={'issues'}>
                    {__companionText(($) => $['companion-errors-cancellations-fallback-corrections'])}
                  </option>
                  <option value={'dialogue'}>{__companionText(($) => $['companion-dialogue-generation'])}</option>
                  <option value={'presentation'}>{__companionText(($) => $['companion-mood-model'])}</option>
                  <option value={'mood-validation'}>{__companionText(($) => $['companion-mood-validation'])}</option>
                  <option value={'turn-ready'}>{__companionText(($) => $['companion-complete-reply-ready'])}</option>
                  <option value={'appearance-validation'}>
                    {__companionText(($) => $['companion-states-and-substates'])}
                  </option>
                  <option value={'memory'}>{__companionText(($) => $['companion-memory-processing'])}</option>
                  <option value={'touch-library'}>
                    {__companionText(($) => $['companion-dialogue-library-generation'])}
                  </option>
                </NativeSelect>
              </Label>
            </div>
            <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
              {__companionText(
                ($) =>
                  $[
                    'companion-basic-logging-excludes-conversation-text-detailed-logs-may-contain-private-chats-relationship-settings-and-prompts-review-them-before-sharing-keys-authentication-headers-image-data-and-model-reasoning-are-not-recorded-logs-are-never-uploaded-automatically-and-do-not-cause-additional-model-calls-only-the-most-recent-7-days-up-to-120-entries-2-mb-are-kept-older-entries-are-removed-automatically'
                  ],
              )}
            </p>
            <div className={'model-log-actions flex items-center gap-[10px] flex-wrap'}>
              <Button variant="ghost" id={'model-log-copy'} className={'primary'}>
                {__companionText(($) => $['companion-copy-filtered-logs'])}
              </Button>
              <Button variant="ghost" id={'model-log-refresh'}>
                {__companionText(($) => $['companion-refresh'])}
              </Button>
              <Button variant="ghost" id={'model-log-clear'} className={'text-button'}>
                {__companionText(($) => $['companion-clear-log'])}
              </Button>
              <span id={'model-log-count'} className="text-[13px] [color:var(--muted-foreground,var(--foreground))]" />
            </div>
            <p
              id={'model-log-status'}
              className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
              role={'status'}
              aria-live={'polite'}
            />
            <ModelUsage />
          </div>
          <ModelLogList />
        </section>
        <div
          id={'toast'}
          className="fixed bottom-[24px] left-1/2 z-20 max-w-[85%] -translate-x-1/2 border border-primary bg-card px-[20px] py-[12px] text-[13px] text-foreground shadow-[0_5px_25px_rgb(20_22_30_/_12%)]"
          role={'status'}
          hidden
        />
      </main>
    </>
  );
}

mountWindow(<Panel />);
window.DesketLibraryView = dialogueLibraryView;
window.renderPanelJournal = journalView.publishSync;
window.renderRecentEvents = recentEvents.publish;
window.characterSettingsLists = characterSettingsLists;
window.renderInteractionParts = interactionParts.publish;
window.renderPanelAbout = aboutView.publish;
window.renderModelLogs = modelLogs.publish;

window.renderWindowOptions = publishOptions;
window.renderAppearanceOverview = appearanceOverview.publish;

window.attachPromptEditor = attachPromptEditor;
window.renderCompanionRecords = companionRecords;
window.renderCharacterArchive = archivePresentation;

window.renderGenericCharacterPreferences = publishGenericCharacter;

declare global {
  interface Window {
    renderGenericCharacterPreferences: typeof publishGenericCharacter;
  }
}
