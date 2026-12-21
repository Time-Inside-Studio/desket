import { NativeSwitch } from '../../../shared/ui/switch';
import { PageHeader } from '../../../shared/ui/page-layout';
import { cn } from '../../../shared/ui/utils';
import { SettingsDetails, settingsCardClassName, settingsSubcardClassName } from '../../../shared/settings-surfaces';
import { useCompanionText } from '../../../shared/companion-text';
import { usePanelText } from '../../../shared/panel-text';
import { CompanionPresentation } from '../../companion-settings';
import { WindowOptions } from '../../../shared/window-options';
import { CharacterLibrary } from '../../character-library';
import { ImageSettingsPanel, QqSettingsPanel, WorldbookPanel } from '../../character-settings';
import { BackupPanel } from '../../backup-panel';
import { WindowSelect } from '../../../shared/ui/window-select';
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
      <PageHeader
        title={__companionText(($) => $['companion-preferences'])}
        description={__companionText(
          ($) => $['companion-arrange-every-detail-of-your-companionship-according-to-your-habits'],
        )}
      />
      <div className={'settings-workspace'}>
        <ScrollArea className="settings-jump" viewport={{ className: 'overscroll-contain' }}>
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
            <Button variant="ghost" data-tab={'memory'}>
              {__companionText(($) => $['companion-memory-summary-and-events'])}
            </Button>
            <Button variant="ghost" data-tab={'library'}>
              {__companionText(($) => $['companion-edit-interactive-lines'])}
            </Button>
            <a href={'#worldbook-options'}>{__companionText(($) => $['companion-worldbook'])}</a>
          </nav>
        </ScrollArea>
        <div className={'settings-sections'}>
          <SettingsDetails
            id={'character-package-options'}
            hidden
            inert
            heading={__companionText(($) => $['companion-desktop-companions-and-resource-packs'])}
            description={__companionText(($) => $['companion-import-characters-add-outfits-and-switch-companions'])}
          >
            <div className="settings-content">
              <CharacterLibrary compact />
            </div>
          </SettingsDetails>
          <SettingsDetails
            id={'desktop-options'}
            open
            heading={__companionText(($) => $['companion-desktop-interaction'])}
            description={__companionText(($) => $['companion-position-mouse-and-companion-rhythm'])}
          >
            <div className="settings-content">
              <Label>
                {__companionText(($) => $['companion-animation-performance'])}
                <WindowSelect id={'performanceMode'}>
                  <option value={'economy'}>{__companionText(($) => $['companion-animation-economy'])}</option>
                  <option value={'balanced'}>{__companionText(($) => $['companion-animation-balanced'])}</option>
                  <option value={'smooth'}>{__companionText(($) => $['companion-animation-smooth'])}</option>
                </WindowSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-edge-peek-angle'])}
                <WindowSelect id={'edgePeekMode'}>
                  <option value={'horizontal'}>{__companionText(($) => $['companion-horizontal-0'])}</option>
                  <option value={'upward'}>{__companionText(($) => $['companion-gentle-tilt-body-tilted-15'])}</option>
                </WindowSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-custom-cursor-size'])}
                <output id={'cursor-scale-label'} htmlFor={'cursorScale'}>
                  {'100%'}
                </output>
                <Input id={'cursorScale'} type={'range'} min={'50'} max={'200'} step={'1'} defaultValue={'100'} />
              </Label>
              <p className="help">
                {__companionText(
                  ($) =>
                    $[
                      'companion-adjust-the-hand-cursor-size-on-hover-and-while-holding-this-applies-to-desktop-and-scene-interactions'
                    ],
                )}
              </p>
              <div className="switch-row compact-switches">
                <Label>
                  <NativeSwitch id={'lockPosition'} />
                  {__companionText(($) => $['companion-lock-position'])}
                </Label>
                <Label>
                  <NativeSwitch id={'lockSize'} />
                  {__companionText(($) => $['companion-lock-size'])}
                </Label>
                <Label>
                  <NativeSwitch id={'alwaysOnTop'} />
                  {__companionText(($) => $['companion-always-on-top'])}
                </Label>
                <Label>
                  <NativeSwitch id={'toolbarAutoHide'} />
                  {__companionText(($) => $['companion-show-toolbar-on-hover'])}
                </Label>
              </div>
              <div className="two-col">
                <Label>
                  {__companionText(($) => $['companion-active-display'])}
                  <WindowSelect id={'displayId'}>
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
                  </WindowSelect>
                </Label>
                <Label>
                  {__companionText(($) => $['companion-movement-area'])}
                  <WindowSelect id={'activityArea'}>
                    <option value={'screen'}>{__companionText(($) => $['companion-current-display-work-area'])}</option>
                    <option value={'bottom'}>{__companionText(($) => $['companion-bottom-edge-of-screen'])}</option>
                    <option value={'nearby'}>{__companionText(($) => $['companion-near-placed-position'])}</option>
                  </WindowSelect>
                </Label>
              </div>
              <div className="two-col">
                <Label>
                  {__companionText(($) => $['companion-companionship-mode'])}
                  <WindowSelect id={'behaviorMode'}>
                    <option value={'fixed'}>{__companionText(($) => $['companion-fixed-pose'])}</option>
                    <option value={'free'}>{__companionText(($) => $['companion-free-movement'])}</option>
                  </WindowSelect>
                </Label>
                <Label>
                  {__companionText(($) => $['companion-care-intensity'])}
                  <WindowSelect id={'careMode'}>
                    <option value={'light'}>{__companionText(($) => $['companion-light-care'])}</option>
                    <option value={'standard'}>{__companionText(($) => $['companion-standard-care'])}</option>
                  </WindowSelect>
                </Label>
              </div>
              <div className="switch-row compact-switches">
                <Label>
                  <NativeSwitch id={'focusMode'} />
                  {__companionText(($) => $['companion-focus-mode'])}
                </Label>
                <Label>
                  <NativeSwitch id={'clickThrough'} />
                  {__companionText(($) => $['companion-click-through'])}
                </Label>
                <Label>
                  <NativeSwitch id={'startPanel'} />
                  {__companionText(($) => $['companion-open-notes-on-startup'])}
                </Label>
                <Label>
                  <NativeSwitch id={'proactive'} />
                  {__companionText(($) => $['companion-occasionally-speak-first'])}
                </Label>
              </div>
              <p className="help" id={'desktop-status'} role={'status'} />
              <p className="settings-tip mt-row text-foreground text-detail">
                {__companionText(
                  ($) =>
                    $[
                      'companion-shortcuts-ctrl-alt-h-hide-ctrl-alt-c-quick-chat-ctrl-alt-f-focus-ctrl-alt-r-normal-appearance'
                    ],
                )}
              </p>
            </div>
          </SettingsDetails>
          <SettingsDetails
            id={'voice-options'}
            heading={__companionText(($) => $['companion-sound-settings'])}
            description={__companionText(($) => $['companion-original-voice-clips-and-volume'])}
          >
            <div className="settings-content">
              <Label className={'check'}>
                <NativeSwitch id={'voiceSound'} />
                {__companionText(($) => $['companion-play-original-voice-clips-while-speaking-or-hugging'])}
              </Label>
              <Label>
                {__companionText(($) => $['companion-volume'])}
                <output id={'voice-volume-label'} htmlFor={'voiceVolume'}>
                  {'45%'}
                </output>
                <Input id={'voiceVolume'} type={'range'} min={'0'} max={'100'} step={'1'} defaultValue={'45'} />
              </Label>
              <p className="help">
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
          </SettingsDetails>
          <SettingsDetails
            id={'appearance-options'}
            heading={__companionText(($) => $['companion-appearance-and-routine'])}
            description={__companionText(($) => $['companion-adult-assets-and-sleep-schedule'])}
          >
            <div className="settings-content">
              <div className={cn(settingsSubcardClassName, 'adult-card')} id={'adult-options'}>
                <h2>{__companionText(($) => $['companion-adult-assets'])}</h2>
                <Label className={'check'}>
                  <NativeSwitch id={'adultMode'} />
                  {__companionText(($) => $['companion-i-have-confirmed-that-this-is-for-private-use-only'])}
                </Label>
                <Label className={'check'}>
                  <NativeSwitch id={'adultAuto'} disabled />
                  {__companionText(($) => $['companion-automatic-partial-undress-temporarily-disabled'])}
                </Label>
                <Button variant="ghost" id={'normal-appearance'}>
                  {__companionText(($) => $['companion-restore-normal-appearance'])}
                </Button>
                <p className="help">
                  {__companionText(
                    ($) =>
                      $[
                        'companion-the-work-outfit-is-selected-only-at-startup-manual-outfit-changes-are-kept-while-running-private-outfits-may-be-selected-manually-outfit-changes-in-chat-require-an-actual-action-and-enabled-assets-a-safe-fallback-still-applies-when-adult-assets-are-turned-off'
                      ],
                  )}
                </p>
              </div>
              <div className={settingsSubcardClassName}>
                <h2>{__companionText(($) => $['companion-character-presentation'])}</h2>
                <Label className={'check'}>
                  <NativeSwitch id={'sceneAutoBody'} />
                  {__companionText(($) => $['companion-also-plan-body-state-and-substate'])}
                </Label>
                <p className="help">
                  {__companionText(
                    ($) =>
                      $[
                        'companion-changes-progress-with-the-conversation-outfit-and-location-changes-follow-actual-actions-pause-or-choose-manually-in-a-scene-private-combinations-use-the-existing-asset-setting'
                      ],
                  )}
                </p>
              </div>
              <div className={settingsSubcardClassName} id={'schedule-options'}>
                <h2>{__companionText(($) => $['companion-rest-and-routine'])}</h2>
                <div className="switch-row flex flex-wrap gap-x-wide gap-y-field">
                  <Label>
                    <NativeSwitch id={'autoSleep'} />
                    {__companionText(($) => $['companion-rest-automatically-at-the-scheduled-time'])}
                  </Label>
                  <Label>
                    {__companionText(($) => $['companion-sleep'])}
                    <WindowSelect id={'sleepStart'}>{hours}</WindowSelect>
                  </Label>
                  <Label>
                    {__companionText(($) => $['companion-wake'])}
                    <WindowSelect id={'sleepEnd'}>{hours}</WindowSelect>
                  </Label>
                </div>
                <Button variant="ghost" data-action={'schedule'}>
                  {__companionText(($) => $['companion-resume-routine'])}
                </Button>
              </div>
            </div>
          </SettingsDetails>
          <div className={generic ? undefined : settingsCardClassName} id={'character-options'}>
            {generic ? (
              <CharacterPreferences generic name={name} />
            ) : (
              <>
                <h2>{__companionText(($) => $['companion-bunji-s-relationship-settings'])}</h2>
                <p className="help">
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
          <p className="footnote text-detail text-muted-foreground mt-panel">
            {'个人使用原型 · 角色美术来自本地示例作品游戏文件'}
          </p>
        </div>
      </div>
      <WorldbookPanel />
      <BackupPanel />
    </section>
  );
}
