import { useCompanionText } from '../../../shared/companion-text';
import { NativeSelect } from '../../../shared/ui/native-select';
import { Button } from '../../../shared/ui/button';
import { Label } from '../../../shared/ui/label';
import { AboutComponents, AboutReleaseNotes, AboutVersion, ModelLogList, ModelUsage } from '../../diagnostics-view';

export function Diagnostics() {
  const __companionText = useCompanionText();
  return (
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
        <div className={'about-content pt-[4px] [overflow-wrap:anywhere] select-text border-t border-border mt-[12px]'}>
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
            <p>{'本桌宠以及其示例作品的apk版本以及由 项目作者 制作（b站同名）（请不要再倒卖apk，有能力支持作者）。'}</p>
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
      <div className={'settings-card bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[20px] mb-[16px]'}>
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
  );
}
