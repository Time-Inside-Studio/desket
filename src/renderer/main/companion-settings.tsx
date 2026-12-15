import { useCompanionText } from '../shared/companion-text';
import { WindowOptions } from '../shared/window-options';
import { Button } from '../shared/ui/button';
import { PageSkeleton } from '../shared/ui/skeleton';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { NativeSelect } from '../shared/ui/native-select';
import { Textarea } from '../shared/ui/textarea';
import { PromptEditor } from './prompt-editor';
import { CompanionEvents, MemoryPreviewResults, MemoryRecords } from './companion-records';

type CompanionApi = { platformManaged?: boolean; companion?: unknown; openManagement?: (target: object) => void };
const api = () => (window as Window & { desket?: CompanionApi }).desket;

function CompanionRoute({ role, hidden }: { role: 'presentation' | 'memory'; hidden: boolean }) {
  const __companionText = useCompanionText();
  const title = __companionText(
    role === 'presentation'
      ? ($) => $['companion-character-presentation-planning-expressions-and-states']
      : ($) => $['companion-memory-summary-memory-extraction'],
  );
  return (
    <form
      id={role + '-model-options'}
      className="settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary"
      data-role={role}
      hidden={hidden}
      inert={hidden}
    >
      <h2>{title}</h2>
      {role === 'presentation' && (
        <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
          {__companionText(
            ($) =>
              $[
                'companion-real-time-chat-first-plans-mood-interest-and-1-3-stages-of-expressions-then-generates-dialogue-and-plays-them-together-once-complete-each-turn-makes-at-most-one-planning-request-and-one-chat-request-memory-processing-is-separate-if-planning-reaches-its-wait-limit-local-presentation-is-used-without-retry-a-complete-valid-plan-is-preferred-when-received-the-selected-idle-expression-returns-after-the-dialogue'
              ],
          )}
        </p>
      )}
      <Label>
        {__companionText(($) => $['companion-api-type'])}
        <NativeSelect name="provider">
          <option value="chat">Chat Completions</option>
          {role === 'presentation' && (
            <option value="jev">{__companionText(($) => $['companion-jev-specific-protocol'])}</option>
          )}
        </NativeSelect>
      </Label>
      <Label>
        {__companionText(($) => $['companion-api-base-url'])}
        <Input name="baseUrl" type="url" maxLength={500} autoComplete="off" />
      </Label>
      <Label>
        {__companionText(($) => $['companion-model'])}
        <Input name="model" type="text" maxLength={500} />
      </Label>
      <Label>
        {__companionText(($) => $['companion-separate-api-key-label'])}
        <Input
          name="apiKey"
          type="password"
          maxLength={4000}
          autoComplete="off"
          placeholder={__companionText(($) => $['companion-leave-blank-to-retain-the-existing-key'])}
        />
      </Label>
      <Label>
        <Input name="enabled" type="checkbox" />
        {' ' + __companionText(($) => $['companion-enable-this-section'])}
      </Label>
      <PromptEditor role={role} />
      {role === 'presentation' && (
        <div>
          <Label>
            {__companionText(($) => $['companion-planning-maximum-output-tokens'])}
            <Input name="maxOutputTokens" type="number" min="1" step="1" defaultValue="10000" required />
          </Label>
          <Label>
            {__companionText(($) => $['companion-maximum-planning-wait-seconds'])}
            <Input name="timeoutSeconds" type="number" min="1" max="60" step="0.001" defaultValue="12" required />
          </Label>
          <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
            {__companionText(
              ($) =>
                $[
                  'companion-enter-any-positive-output-token-limit-for-the-chat-protocol-the-default-is-10000-separate-from-the-dialogue-limit-the-app-imposes-no-fixed-maximum-jev-does-not-receive-a-token-parameter-some-models-count-reasoning-tokens-so-raising-the-limit-can-increase-cost-and-wait-time-supported-limits-depend-on-the-provider-the-default-wait-is-12-seconds-configurable-from-1-60-seconds-changes-apply-after-saving'
                ],
            )}
          </p>
        </div>
      )}
      <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground route-state"></p>
      <Button type="submit" className="primary" variant="ghost">
        {__companionText(($) => $['companion-save-section'])}
      </Button>
      {role === 'presentation' && (
        <Label className="check">
          <Input type="checkbox" name="appearanceEnabled" />
          {' ' + __companionText(($) => $['companion-also-plan-body-state-and-substate-desktop-and-scene-chat'])}
        </Label>
      )}
      <Button variant="ghost" type="button" className="text-button route-models">
        {__companionText(($) => $['companion-find-available-models'])}
      </Button>
      <Button variant="ghost" type="button" className="text-button route-test">
        {__companionText(($) => $['companion-test-api'])}
      </Button>
      <Button variant="ghost" type="button" className="text-button route-cancel">
        {__companionText(($) => $['companion-cancel-request'])}
      </Button>
      <Button variant="ghost" type="button" className="text-button route-clear">
        {__companionText(($) => $['companion-clear-key'])}
      </Button>
      <p
        className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground route-probe-status"
        role="status"
        aria-live="polite"
      />
      <Label className="route-results" hidden>
        {__companionText(($) => $['companion-models-returned-by-the-service-select-to-fill-then-save'])}
        <NativeSelect
          id={role + '-route-model-picker'}
          className="route-model-picker"
          aria-label={title + __companionText(($) => $['companion-available-models'])}
        >
          <WindowOptions id={role + '-route-model-picker'} />
        </NativeSelect>
      </Label>
      <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
        {role === 'presentation'
          ? __companionText(
              ($) =>
                $[
                  'companion-searching-only-reads-the-model-list-and-generates-no-content-jev-uses-a-dedicated-protocol-if-listing-is-unsupported-enter-jev-latest-manually-and-test'
                ],
            )
          : __companionText(
              ($) =>
                $[
                  'companion-memory-summarization-requires-a-text-generation-model-supporting-chat-completions-jev-cannot-be-used-searching-and-testing-do-not-change-existing-memories'
                ],
            )}
      </p>
    </form>
  );
}

export function CompanionPresentation() {
  const __companionText = useCompanionText();
  const integration = api();
  if (!integration?.companion) return null;
  const route = <CompanionRoute role="presentation" hidden={!!integration.platformManaged} />;
  return (
    <details
      id="companion-options"
      className="settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]"
    >
      <summary>
        <span>
          <b>{__companionText(($) => $['companion-character-presentation-api'])}</b>
          <small>{__companionText(($) => $['companion-expression-mood-and-body-state-planning'])}</small>
        </span>
        <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
          {__companionText(($) => $['companion-expand'])}
        </i>
      </summary>
      <div className="settings-content border-t border-border p-[15px_16px_16px]">
        <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
          {__companionText(
            ($) =>
              $[
                'companion-character-dialogue-continues-to-use-text-chat-when-the-auxiliary-model-is-disabled-local-presentation-remains-active-models-are-not-installed-automatically-qq-is-configured-separately-below-new-tail-artwork-is-still-in-progress'
              ],
          )}
        </p>
        <p id="companion-usage" className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"></p>
        <p
          id="companion-status"
          className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"
          role="status"
        ></p>
        <div id="companion-routes">{route}</div>
      </div>
    </details>
  );
}

export function CompanionMemory() {
  const __companionText = useCompanionText();
  const integration = api();
  if (!integration?.companion) return <div id="memory-sections" className="settings-sections" />;
  return (
    <div id="memory-sections" className="settings-sections">
      <details
        id="memory-options"
        className="settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]"
        open
      >
        <summary>
          <span>
            <b>{__companionText(($) => $['companion-memory-summary-and-local-memory'])}</b>
            <small>
              {__companionText(($) => $['companion-summary-model-automatic-processing-and-saved-memories'])}
            </small>
          </span>
          <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
            {__companionText(($) => $['companion-expand'])}
          </i>
        </summary>
        <div className="settings-content border-t border-border p-[15px_16px_16px]">
          {integration.platformManaged && (
            <Button
              variant="ghost"
              type="button"
              className="text-button"
              onClick={() => integration.openManagement({ page: 'settings', section: 'links' })}
            >
              {__companionText(($) => $['companion-configure-global-memory-api'])}
            </Button>
          )}
          <div id="memory-routes">
            <CompanionRoute role="memory" hidden={!!integration.platformManaged} />
          </div>
          <p
            id="memory-summary-status"
            className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"
            role="status"
            aria-live="polite"
          />
          <p
            className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground section-operation-status"
            role="status"
            aria-live="polite"
          />
          <section
            id="memory-section"
            className="settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary"
          >
            <h2>{__companionText(($) => $['companion-local-memory'])}</h2>
            <Label>
              <Input id="memory-auto" type="checkbox" disabled={!!integration.platformManaged} />{' '}
              {__companionText(
                ($) =>
                  $['companion-automatically-process-every-six-successful-conversation-turns-memory-model-required'],
              )}
            </Label>
            <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
              {__companionText(
                ($) =>
                  $[
                    'companion-only-information-explicitly-stated-by-the-user-is-extracted-up-to-six-memories-1200-characters-are-recalled-the-limit-is-1000-entries-or-4-mb-pinned-memories-and-those-linked-to-active-reminders-are-not-automatically-discarded-date-candidates-require-confirmation-disabling-automatic-memory-keeps-existing-data-manual-saving-does-not-call-a-model-remember-beside-a-message-in-the-long-chat-and-automatic-processing-require-the-memory-model-and-may-incur-charges'
                  ],
              )}
            </p>
            <form id="memory-add">
              <Label>
                {__companionText(($) => $['companion-manual-memory'])}
                <Textarea name="text" maxLength={600} required rows={2}></Textarea>
              </Label>
              <Button type="submit" className="secondary" variant="ghost">
                {__companionText(($) => $['companion-save-locally-and-pin-to-top'])}
              </Button>{' '}
              <Button type="button" id="memory-retry" className="text-button" variant="ghost">
                {__companionText(($) => $['companion-retry-paused-processing'])}
              </Button>{' '}
              <Button type="button" id="memory-cancel" className="text-button" variant="ghost">
                {__companionText(($) => $['companion-cancel-processing'])}
              </Button>
            </form>
            <section
              id="memory-preview"
              className="settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary"
            >
              <h3>{__companionText(($) => $['companion-recall-preview'])}</h3>
              <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
                {__companionText(
                  ($) =>
                    $[
                      'companion-enter-a-sentence-to-see-which-memories-would-be-selected-now-and-why-up-to-six-entries-1200-characters-mentions-and-query-history-are-not-updated-if-vector-or-external-memory-is-enabled-the-selected-service-encodes-pending-memories-and-the-query-which-may-incur-charges-with-enhancements-off-searching-is-local-limited-rules-may-miss-ambiguity-check-the-original-text-edit-or-forget-conflicts-below-an-update-date-is-not-necessarily-the-date-the-statement-was-made'
                    ],
                )}
              </p>
              <form id="memory-preview-form">
                <Label>
                  {__companionText(($) => $['companion-text-to-preview'])}
                  <Textarea name="query" rows={2} maxLength={2000} required autoComplete="off"></Textarea>
                </Label>
                <Button type="submit" className="secondary" variant="ghost">
                  {__companionText(($) => $['companion-preview-recall'])}
                </Button>{' '}
                <Button type="reset" className="text-button" variant="ghost">
                  {__companionText(($) => $['companion-clear-preview'])}
                </Button>
              </form>
              <p
                id="memory-preview-status"
                className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"
                role="status"
                aria-live="polite"
              ></p>
              <PageSkeleton layout="article" label={__companionText(($) => $['companion-loading-local-memory-results'])} />
              <MemoryPreviewResults />
            </section>
            <Input
              id="memory-search"
              type="search"
              placeholder={__companionText(($) => $['companion-search-memory-content-and-sources'])}
              aria-label={__companionText(($) => $['companion-search-local-memory'])}
            />
            <NativeSelect id="memory-filter">
              <option value="all">{__companionText(($) => $['companion-all-memories'])}</option>
              <option value="pinned">{__companionText(($) => $['companion-pin'])}</option>
              <option value="constraint">{__companionText(($) => $['companion-dietary-restrictions'])}</option>
              <option value="conflict">{__companionText(($) => $['companion-possible-conflict'])}</option>
            </NativeSelect>
            <MemoryRecords />
          </section>
        </div>
      </details>
      <details
        id="event-options"
        className="settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]"
      >
        <summary>
          <span>
            <b>{__companionText(($) => $['companion-important-events-and-memos'])}</b>
            <small>{__companionText(($) => $['companion-birthdays-anniversaries-and-reminders'])}</small>
          </span>
          <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
            {__companionText(($) => $['companion-expand'])}
          </i>
        </summary>
        <div className="settings-content border-t border-border p-[15px_16px_16px]">
          <p
            className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground section-operation-status"
            role="status"
            aria-live="polite"
          />
          <section
            id="event-section"
            className="settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary"
          >
            <h2>{__companionText(($) => $['companion-important-events-and-memos'])}</h2>
            <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
              {__companionText(
                ($) =>
                  $[
                    'companion-beijing-time-gregorian-calendar-reminders-are-processed-only-while-the-app-runs-after-restart-only-reminders-still-valid-within-24-hours-are-caught-up-advance-greeting-generation-calls-the-chat-model-once-and-does-not-retry-automatically-on-failure-a-local-note-is-used-when-no-api-is-available'
                  ],
              )}
            </p>
            <form id="event-add">
              <Input name="id" type="hidden" />
              <Label>
                {__companionText(($) => $['companion-event-name'])}
                <Input name="title" type="text" maxLength={160} required />
              </Label>
              <Label>
                {__companionText(($) => $['companion-event-time-beijing-time'])}
                <Input name="when" type="datetime-local" required />
              </Label>
              <div className="two-col grid grid-cols-[1fr_1fr] gap-[15px]">
                <Label>
                  {__companionText(($) => $['companion-generate-greeting-ahead-hours'])}
                  <Input name="advanceHours" type="number" min="0" max="720" defaultValue="24" required />
                </Label>
                <Label>
                  {__companionText(($) => $['companion-remind-ahead-minutes'])}
                  <Input name="remindMinutes" type="number" min="0" max="43200" defaultValue="0" required />
                </Label>
              </div>
              <Label>
                {__companionText(($) => $['companion-reminder-channel'])}
                <NativeSelect name="channel">
                  <option value="desktop">{__companionText(($) => $['companion-desktop-only'])}</option>
                  <option value="both">{__companionText(($) => $['companion-desktop-and-linked-qq'])}</option>
                </NativeSelect>
              </Label>
              <div className="switch-row flex flex-wrap gap-[12px_28px]">
                <Label>
                  <Input name="annual" type="checkbox" />
                  {' ' + __companionText(($) => $['companion-repeat-every-year'])}
                </Label>
                <Label>
                  <Input name="generate" type="checkbox" defaultChecked />
                  {' ' + __companionText(($) => $['companion-generate-greeting-in-advance'])}
                </Label>
                <Label>
                  <Input name="enabled" type="checkbox" defaultChecked />
                  {' ' + __companionText(($) => $['companion-enable-reminder'])}
                </Label>
              </div>
              <Button type="submit" className="primary" variant="ghost">
                {__companionText(($) => $['companion-confirm-and-save-event'])}
              </Button>{' '}
              <Button type="reset" className="text-button" variant="ghost">
                {__companionText(($) => $['companion-clear-editor'])}
              </Button>
            </form>
            <CompanionEvents />
          </section>
        </div>
      </details>
    </div>
  );
}
