import { settingsCardClassName } from '../../../shared/settings-surfaces';
import { PageHeader, ActionRow } from '../../../shared/ui/page-layout';
import { useCompanionText } from '../../../shared/companion-text';
import { WindowSelect } from '../../../shared/ui/window-select';
import { Button } from '../../../shared/ui/button';
import { Label } from '../../../shared/ui/label';
import { ModelLogList, ModelUsage } from '../../diagnostics-view';

export function Diagnostics() {
  const __companionText = useCompanionText();
  return (
    <section id={'logs'} className="page platform-enter m-auto" hidden>
      <PageHeader
        title={__companionText(($) => $['companion-model-log'])}
        description={__companionText(
          ($) => $['companion-keep-the-status-of-each-generation-locally-from-mood-planning-to-the-final-reply'],
        )}
      />
      <div className={settingsCardClassName}>
        <div className="model-log-tools grid gap-panel">
          <Label>
            {__companionText(($) => $['companion-log-detail-level'])}
            <WindowSelect id={'model-log-level'}>
              <option value={'off'}>{__companionText(($) => $['companion-off-do-not-record-new-logs'])}</option>
              <option value={'basic'}>
                {__companionText(($) => $['companion-basic-status-duration-and-expression-diagnostics'])}
              </option>
              <option value={'detailed'}>
                {__companionText(($) => $['companion-detailed-also-includes-length-limited-requests-and-replies'])}
              </option>
            </WindowSelect>
          </Label>
          <Label>
            {__companionText(($) => $['companion-view'])}
            <WindowSelect id={'model-log-filter'}>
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
            </WindowSelect>
          </Label>
        </div>
        <p className="help">
          {__companionText(
            ($) =>
              $[
                'companion-basic-logging-excludes-conversation-text-detailed-logs-may-contain-private-chats-relationship-settings-and-prompts-review-them-before-sharing-keys-authentication-headers-image-data-and-model-reasoning-are-not-recorded-logs-are-never-uploaded-automatically-and-do-not-cause-additional-model-calls-only-the-most-recent-7-days-up-to-120-entries-2-mb-are-kept-older-entries-are-removed-automatically'
              ],
          )}
        </p>
        <ActionRow className="model-log-actions">
          <Button id={'model-log-copy'}>{__companionText(($) => $['companion-copy-filtered-logs'])}</Button>
          <Button variant="ghost" id={'model-log-refresh'}>
            {__companionText(($) => $['companion-refresh'])}
          </Button>
          <Button variant="ghost" id={'model-log-clear'}>
            {__companionText(($) => $['companion-clear-log'])}
          </Button>
          <span id={'model-log-count'} className="text-body text-muted-foreground" />
        </ActionRow>
        <p id={'model-log-status'} className="help" role={'status'} aria-live={'polite'} />
        <ModelUsage />
      </div>
      <ModelLogList />
    </section>
  );
}
