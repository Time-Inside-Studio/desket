import { cn } from '../shared/ui/utils';
import { settingsCardClassName } from '../shared/settings-surfaces';
import { Badge } from '../shared/ui/badge';
import { EmptyState } from '../shared/ui/page-layout';
import { useCompanionText } from '../shared/companion-text';
import { usePanelText, type PanelSelector } from '../shared/panel-text';
import { localizedAboutText } from '../shared/about-messages.mts';
import { useTranslation } from 'react-i18next';
import { createWindowView } from '../shared/window-view';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';

const names: Record<string, PanelSelector> = {
  dialogue: ($) => $['panel-dialogue-generation'],
  presentation: ($) => $['panel-mood-model'],
  'mood-validation': ($) => $['panel-mood-validation'],
  'turn-ready': ($) => $['panel-complete-response-ready'],
  'appearance-validation': ($) => $['panel-state-and-substate'],
  memory: ($) => $['panel-memory-processing'],
  'touch-library': ($) => $['panel-dialogue-library-generation'],
  probe: ($) => $['panel-service-test'],
};
const statuses: Record<string, PanelSelector> = {
  running: ($) => $['panel-generating'],
  success: ($) => $['panel-completed'],
  error: ($) => $['panel-error'],
  cancelled: ($) => $['panel-canceled-timed-out'],
  interrupted: ($) => $['panel-previous-run-interrupted'],
};
type About = {
  version: string;
  build: string;
  date: string;
  platform: string;
  arch: string;
  edition: string;
  maker: string;
  notes: string[];
  components: {
    id: string;
    name: string;
    version: string;
    license: string;
    purpose: string;
    source: string;
    notice?: string;
  }[];
};
type Log = {
  id: string;
  role: string;
  time: number;
  model?: string;
  durationMs?: number;
  status: string;
  turn?: string;
  traceId?: string;
  service?: string;
  error?: string;
  diagnostic?: {
    usage?: { prompt_tokens?: number; input_tokens?: number; completion_tokens?: number; output_tokens?: number };
    textLength?: { generatedChars: number; returnedChars: number; truncated: boolean };
  };
  details?: object;
};
type Usage = {
  day: string;
  role: string;
  model: string;
  calls: number;
  failed: number;
  cancelled: number;
  input: number;
  output: number;
  unknown: number;
};
type ModelLogs = {
  rows: Log[];
  level: string;
  usage: Usage[];
  prices: { model: string; input: number; output: number; currency: string }[];
  copy: (ids: string[]) => void;
};
export const aboutView = createWindowView<About | null>(null);
export const modelLogs = createWindowView<ModelLogs | null>(null);

export function AboutVersion() {
  const __companionText = useCompanionText();
  const text = usePanelText();
  const info = aboutView.useSnapshot();
  const rows: [PanelSelector, string][] = info
    ? [
        [($) => $['panel-version'], info.version],
        [($) => $['panel-build'], info.build],
        [($) => $['panel-release-date'], info.date],
        [($) => $['panel-platform'], `${info.platform} · ${info.arch}`],
        [($) => $['panel-edition'], localizedAboutText(info.edition, text)],
        [($) => $['panel-created-by'], info.maker],
      ]
    : [];
  return (
    <dl
      id="about-version"
      className="about-version grid gap-x-wide gap-y-row my-row"
      aria-label={__companionText(($) => $['companion-current-version-information'])}
    >
      {rows.map(([name, value], index) => (
        <div key={index}>
          <dt>{text(name)}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AboutReleaseNotes() {
  const text = usePanelText();
  const info = aboutView.useSnapshot();
  return (
    <ul id="about-release-notes" className="about-release-notes pl-wide">
      {info?.notes.map((note, index) => (
        <li key={index}>{localizedAboutText(note, text)}</li>
      ))}
    </ul>
  );
}

export function AboutComponents() {
  const __companionText = useCompanionText();
  const text = usePanelText();
  const info = aboutView.useSnapshot();
  return (
    <div id="about-components">
      {info?.components.map((item) => (
        <details key={item.id} className="about-component py-control border-t border-border" data-component={item.id}>
          <summary>
            <b>{item.name}</b>
            <span>{localizedAboutText(item.version, text)}</span>
            <small>{localizedAboutText(item.license, text)}</small>
          </summary>
          <p>{localizedAboutText(item.purpose, text)}</p>
          <p className="about-source about-source-text text-foreground">
            {text(($) => $['panel-project-source'], { source: item.source })}
          </p>
          <ScrollArea
            className="about-license-scroll"
            viewport={{
              role: 'region',
              'aria-label': text(($) => $['panel-license'], { name: item.name }),
              className: 'overscroll-contain',
            }}
          >
            <pre>
              {item.notice
                ? localizedAboutText(item.notice, text)
                : __companionText(($) => $['companion-the-original-license-text-is-distributed-with-the-component'])}
            </pre>
          </ScrollArea>
        </details>
      ))}
    </div>
  );
}

export function ModelUsage() {
  const __companionText = useCompanionText();
  const text = usePanelText();
  const data = modelLogs.useSnapshot();
  return (
    <details className={settingsCardClassName}>
      <summary>{__companionText(($) => $['companion-requests-and-token-usage-last-30-days'])}</summary>
      <p className="help">
        {__companionText(
          ($) =>
            $[
              'companion-only-real-requests-made-while-logging-was-enabled-are-counted-usage-is-marked-unknown-when-the-service-does-not-report-it-cost-is-estimated-from-your-price-per-million-tokens-and-covers-known-usage-only-clearing-logs-also-clears-this-summary'
            ],
        )}
      </p>
      <Label>
        {__companionText(($) => $['companion-date'])}
        <Input id="usage-day" type="date" />
      </Label>
      <div id="usage-rows">
        {data?.usage.map((item, index) => {
          const rate = data.prices.find((price) => price.model === item.model);
          const cost = rate
            ? `${((item.input * rate.input + item.output * rate.output) / 1_000_000).toFixed(4)} ${rate.currency}`
            : text(($) => $['panel-price-not-set']);
          return (
            <p key={`${item.day}:${item.role}:${item.model}:${index}`} className="help [overflow-wrap:anywhere]">
              {text(
                ($) =>
                  $[
                    'panel-calls-failed-canceled-input-output-tokens-calls-with-unknown-usage-estimated-cost-for-known-usage'
                  ],
                {
                  day: item.day,
                  role: names[item.role] ? text(names[item.role]) : item.role,
                  model: item.model,
                  calls: item.calls,
                  failed: item.failed,
                  cancelled: item.cancelled,
                  input: item.input,
                  output: item.output,
                  unknown: item.unknown,
                  cost,
                },
              )}
            </p>
          );
        })}
        {data?.usage.length === 0 && (
          <p className="help">{__companionText(($) => $['companion-there-is-no-usage-record-yet'])}</p>
        )}
      </div>
      <form id="usage-price">
        <Label>
          {__companionText(($) => $['companion-model-id'])}
          <Input name="model" maxLength={500} required />
        </Label>
        <div className="two-col">
          <Label>
            {__companionText(($) => $['companion-input-price-million-tokens'])}
            <Input name="input" type="number" min={0} step="any" required />
          </Label>
          <Label>
            {__companionText(($) => $['companion-output-price-million-tokens'])}
            <Input name="output" type="number" min={0} step="any" required />
          </Label>
        </div>
        <Label>
          {__companionText(($) => $['companion-currency'])}
          <Input name="currency" maxLength={12} defaultValue="CNY" required />
        </Label>
        <Button variant="ghost" type="submit">
          {__companionText(($) => $['companion-save-estimated-prices'])}
        </Button>
      </form>
    </details>
  );
}

export function ModelLogList() {
  const __companionText = useCompanionText();
  const text = usePanelText();
  const { i18n } = useTranslation();
  const data = modelLogs.useSnapshot();
  return (
    <div
      id="model-log-list"
      className="mt-panel grid gap-panel"
      aria-label={__companionText(($) => $['companion-local-model-call-log'])}
    >
      {data?.rows.map((row) => {
        const usage = row.diagnostic?.usage;
        const length = row.diagnostic?.textLength;
        return (
          <details className={cn(settingsCardClassName, 'model-log-entry')} data-id={row.id} key={row.id}>
            <summary>
              <span className="model-log-heading flex flex-col gap-compact min-w-0">
                <b>{names[row.role] ? text(names[row.role]) : row.role}</b>
                <small>{`${new Date(row.time).toLocaleString(i18n.resolvedLanguage || i18n.language, { hour12: false })} · ${row.model || text(($) => $['panel-local-processing'])}${Number.isFinite(row.durationMs) ? ` · ${row.durationMs} ms` : ''}`}</small>
              </span>
              <Badge
                variant={row.status === 'error' ? 'destructive' : row.status === 'success' ? 'success' : 'secondary'}
                className="model-log-badge"
              >
                {statuses[row.status] ? text(statuses[row.status]) : row.status}
              </Badge>
            </summary>
            <p className="help">
              {text(($) => $['panel-call'], { id: row.id.slice(0, 8) })}
              {row.turn ? ` · ${text(($) => $['panel-turn'], { id: row.turn.slice(0, 8) })}` : ''}
              {row.service ? ` · ${row.service}` : ''}
            </p>
            {row.error && <p className="model-log-error">{row.error}</p>}
            {usage && (
              <p className="help">
                {text(($) => $['panel-usage-reported-by-service-input-output-tokens'], {
                  input: usage.prompt_tokens ?? usage.input_tokens ?? text(($) => $['panel-unknown']),
                  output: usage.completion_tokens ?? usage.output_tokens ?? text(($) => $['panel-unknown']),
                })}
              </p>
            )}
            {length && (
              <p className="help">
                {text(($) => $['panel-text-characters-generated-retained'], {
                  generated: length.generatedChars,
                  returned: length.returnedChars,
                })}
                {length.truncated ? ` · ${text(($) => $['panel-truncated'])}` : ''}
              </p>
            )}
            <ScrollArea
              className="model-log-details-scroll"
              viewport={{
                role: 'region',
                'aria-label': text(($) => $['panel-log-details-available-to-select-and-copy']),
                className: 'overscroll-contain',
              }}
            >
              <pre>
                {JSON.stringify(
                  { diagnostic: row.diagnostic || undefined, details: row.details || undefined },
                  null,
                  2,
                )}
              </pre>
            </ScrollArea>
            {!row.details && (
              <p className="help">
                {__companionText(
                  ($) =>
                    $[
                      'companion-this-log-does-not-contain-request-or-response-text-once-detailed-logging-is-enabled-only-new-logs-contain-text'
                    ],
                )}
              </p>
            )}
            <Button variant="ghost" type="button" onClick={() => data.copy([row.id])}>
              {__companionText(($) => $['companion-copy-this-log'])}
            </Button>
            {row.traceId && (
              <Button
                variant="ghost"
                type="button"
                onClick={() => {
                  const host = (
                    window as Window & { desket?: { openManagement: (target: object) => Promise<unknown> } }
                  ).desket;
                  void host?.openManagement({ page: 'diagnostics', traceId: row.traceId });
                }}
              >
                {text(($) => $['panel-view-full-trace'])}
              </Button>
            )}
          </details>
        );
      })}
      {data?.rows.length === 0 && (
        <EmptyState className="journal-empty text-body leading-relaxed">
          {data.level === 'off'
            ? __companionText(
                ($) =>
                  $[
                    'companion-logging-is-off-existing-entries-remain-new-generations-will-be-recorded-when-it-is-enabled-again'
                  ],
              )
            : __companionText(
                ($) =>
                  $['companion-no-matching-logs-the-next-model-generation-will-appear-here-without-an-extra-api-call'],
              )}
        </EmptyState>
      )}
    </div>
  );
}

declare global {
  interface Window {
    renderPanelAbout: typeof aboutView.publish;
    renderModelLogs: typeof modelLogs.publish;
  }
}
