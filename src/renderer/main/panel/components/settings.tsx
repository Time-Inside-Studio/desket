import { useCompanionText } from '../../../shared/companion-text';
import { usePanelText } from '../../../shared/panel-text';
import { CompanionPresentation } from '../../companion-settings';
import { WindowOptions } from '../../../shared/window-options';
import { CharacterLibrary } from '../../character-library';
import { ImageSettingsPanel, QqSettingsPanel, WorldbookPanel } from '../../character-settings';
import { BackupPanel } from '../../backup-panel';
import { NativeSelect } from '../../../shared/ui/native-select';
import { ScrollArea } from '../../../shared/ui/scroll-area';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Label } from '../../../shared/ui/label';
import { CharacterPreferences } from './character-preferences';
import { ChatModelSettings } from './chat-model-settings';

const hours = Array.from({ length: 24 }, (_, hour) => (
  <option key={hour} value={hour}>{`${String(hour).padStart(2, '0')}:00`}</option>
));

export function Settings({ generic, name, hasVoice }: { generic: boolean; name: string; hasVoice: boolean }) {
  const __companionText = useCompanionText();
  const text = usePanelText();
  return (
    <section id={'settings'} className="page platform-enter m-auto" hidden>
      <header className={'settings-head flex justify-between gap-[20px] mb-[14px] items-end'}>
        <div>
          <div className={'eyebrow'}>{'BUNJI / OPTIONS'}</div>
          <h1>{__companionText(($) => $['companion-preferences'])}</h1>
          <p>
            {__companionText(($) => $['companion-arrange-every-detail-of-your-companionship-according-to-your-habits'])}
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
            <a href={'#character-options'}>{__companionText(($) => $['companion-character-relationship-settings'])}</a>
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
                  <option value={'upward'}>{__companionText(($) => $['companion-gentle-tilt-body-tilted-15'])}</option>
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
                    <option value={'screen'}>{__companionText(($) => $['companion-current-display-work-area'])}</option>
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
                      hasVoice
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
                className={'settings-subcard adult-card m-[0_0_10px] p-[11px_12px] border border-border bg-secondary'}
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
          <ChatModelSettings generic={generic} />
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
  );
}
