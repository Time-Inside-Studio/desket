import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { useTranslation } from 'react-i18next';
import { Notice, PageToolbar, Toolbar } from '../../shared/ui/page-layout';
import { Card } from '../../shared/ui/card';
import { Button } from '../../shared/ui/button';
import { NativeSwitch } from '../../shared/ui/switch';
import { registerNamespacedResources } from '../../shared/i18n';
import { homeStates, tasks } from '../../../shared/contracts/operation-guide';
import { useGuidance } from './guidance';
import {
  BRAND_INTRO_STATE_EVENT,
  requestBrandIntroReplay,
  setBrandIntroSeen,
  shouldShowBrandIntro,
} from './brand-intro';
import type { MemorySnapshot } from './dev-memory-types';
import { devToolsCatalogs, type DevToolsKey } from './dev-tools-text';

registerNamespacedResources('dev-tools', devToolsCatalogs);

const mib = 1024 * 1024;
const cell = 'px-field py-control border-b border-border align-top';
const headingCell = `${cell} text-start text-caption font-medium text-muted-foreground`;
const numberCell = `${cell} text-end font-mono tabular-nums whitespace-nowrap`;

function Surface({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="min-w-0 gap-0 rounded-panel py-0">
      <h2 className="px-field py-control text-body font-semibold">{title}</h2>
      {children}
    </Card>
  );
}

function BrandIntroControls() {
  const { t } = useTranslation('dev-tools');
  const [playOnNextLaunch, setPlayOnNextLaunch] = useState(() => shouldShowBrandIntro());

  useEffect(() => {
    const sync = () => setPlayOnNextLaunch(shouldShowBrandIntro());
    window.addEventListener(BRAND_INTRO_STATE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(BRAND_INTRO_STATE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return (
    <Surface title={t(($) => $.brandIntro)}>
      <div className="grid gap-control px-field pb-field">
        <Toolbar>
          <Button size="compact" variant="outline" onClick={requestBrandIntroReplay}>
            {t(($) => $.brandIntroReplay)}
          </Button>
          <label className="flex min-h-field-control w-fit items-center gap-control">
            <NativeSwitch
              checked={playOnNextLaunch}
              onChange={(event) => setBrandIntroSeen(!event.currentTarget.checked)}
            />
            {t(($) => $.brandIntroNextLaunch)}
          </label>
        </Toolbar>
        <p className="text-caption text-muted-foreground">{t(($) => $.brandIntroHint)}</p>
      </div>
    </Surface>
  );
}

function GuideFlags() {
  const { t } = useTranslation('dev-tools');
  const { t: core } = useTranslation();
  const { preferences, failed, update } = useGuidance();
  const homeLabels = {
    new: t(($) => $.guideNew),
    desktop: core(($) => $['core-guide-desktop']),
    chat: core(($) => $['core-guide-chat']),
    explore: core(($) => $['core-guide-explore']),
    complete: t(($) => $.guideComplete),
    skipped: t(($) => $.guideSkipped),
  };
  const taskLabels = {
    import: t(($) => $.guideImport),
    'ai-choice': t(($) => $.guideAiChoice),
    models: t(($) => $.guideModels),
    wardrobe: t(($) => $.guideWardrobe),
    'quick-chat': t(($) => $.guideQuickChat),
    'long-chat': t(($) => $.guideLongChat),
    memory: t(($) => $.guideMemory),
    'pure-chat': t(($) => $.guidePureChat),
    'sync-hint': t(($) => $.guideSyncHint),
    sync: core(($) => $['platform-extra-pocket-title']),
    editor: t(($) => $.guideEditor),
    sound: core(($) => $['core-guide-volume']),
    desktop: t(($) => $.guideLocate),
    defaults: t(($) => $.guideDefaults),
  };
  const skipped = preferences?.home === 'skipped';
  return (
    <Surface title={t(($) => $.guideFlags)}>
      <div className="grid gap-control px-field pb-field">
        {failed ? (
          <Notice tone="error" className="flex flex-wrap items-center justify-between gap-control">
            {t(($) => $.guideError)}
            <Button size="compact" variant="outline" onClick={() => update({ action: 'read' })}>
              {core(($) => $['core-common-retry'])}
            </Button>
          </Notice>
        ) : !preferences ? (
          <p role="status">{core(($) => $['core-common-loading'])}</p>
        ) : (
          <>
            <Toolbar>
              <div role="group" aria-label={t(($) => $.guideHome)} className="flex flex-wrap items-center gap-compact">
                <span className="me-control text-caption text-muted-foreground">{t(($) => $.guideHome)}</span>
                {homeStates.map((home) => (
                  <Button
                    key={home}
                    size="compact"
                    variant={preferences.home === home ? 'default' : 'outline'}
                    aria-pressed={preferences.home === home}
                    onClick={() => update({ action: 'dev', flag: 'home', value: home })}
                  >
                    {homeLabels[home]}
                  </Button>
                ))}
              </div>
              <Button
                className="ms-auto"
                size="compact"
                variant="secondary"
                onClick={() => update({ action: 'dev', flag: 'reset' })}
              >
                {t(($) => $.guideReset)}
              </Button>
            </Toolbar>
            <div className="grid gap-x-panel @min-[440px]:grid-cols-2 @min-[720px]:grid-cols-3">
              {tasks.map((task) => (
                <label key={task} className="flex min-h-field-control w-fit items-center gap-control">
                  <NativeSwitch
                    disabled={skipped}
                    checked={!preferences.dismissed.includes(task)}
                    onChange={(event) => update({ action: 'dev', flag: task, value: event.currentTarget.checked })}
                  />
                  {taskLabels[task]}
                </label>
              ))}
            </div>
            <p className="text-caption text-muted-foreground" role="status">
              {skipped ? t(($) => $.guideSkippedHint) : t(($) => $.guideHint)}
            </p>
          </>
        )}
      </div>
    </Surface>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-panel gap-y-compact px-field pb-field text-caption">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground [overflow-wrap:anywhere]">{label}</dt>
          <dd className="text-end font-mono tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function DevTools({
  active,
  sample,
}: {
  active: boolean;
  sample: (detail?: boolean) => Promise<MemorySnapshot>;
}) {
  const { t, i18n } = useTranslation('dev-tools');
  const label = (key: DevToolsKey) => t(($) => $[key]);
  const decimal = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
  const format = (bytes: number | null | undefined) => (bytes == null ? '–' : `${decimal.format(bytes / mib)} MiB`);
  const [current, setCurrent] = useState<MemorySnapshot>();
  const [reference, setReference] = useState<MemorySnapshot>();
  const [detail, setDetail] = useState<MemorySnapshot>();
  const [paused, setPaused] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const ongoing = useRef<Promise<void> | null>(null);
  const analysisRequested = useRef(false);

  const read = useCallback(
    async (analyze = false) => {
      if (analysisRequested.current || (!analyze && ongoing.current)) return;
      if (analyze) {
        analysisRequested.current = true;
        setAnalyzing(true);
        await ongoing.current;
      }
      const task = (async () => {
        try {
          const next = await sample(analyze);
          setCurrent(next);
          if (analyze) setDetail(next);
          setError('');
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      })();
      ongoing.current = task;
      await task;
      ongoing.current = null;
      if (analyze) {
        analysisRequested.current = false;
        setAnalyzing(false);
      }
    },
    [sample],
  );

  useEffect(() => {
    if (!active || paused) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function poll() {
      if (!document.hidden) await read();
      if (!stopped) timer = setTimeout(poll, 3000);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, paused, read]);

  const processKinds: Record<string, string> = {
    go: label('goHost'),
    runtime: current?.runtime.name ?? label('runtime'),
    webview: label('webview'),
    'webview-child': label('webviewChild'),
    'webview-content': label('webviewContent'),
    renderer: label('renderer'),
    plugin: label('plugin'),
    gpu: label('gpu'),
    child: label('child'),
  };
  const windowKinds: Record<string, string> = {
    platform: label('platform'),
    pet: label('pet'),
    toolbar: label('toolbar'),
    'native-wardrobe': label('wardrobe'),
    panel: label('panel'),
    mini: label('quickChat'),
    'long-chat': label('chat'),
    speech: label('speech'),
    scene: label('scene'),
    bath: label('bath'),
    'file-search': label('fileSearch'),
    'scenario-stage': label('scenario'),
  };
  const baseline = new Map<number, number | null>(reference?.processes.map((row) => [row.pid, row.workingBytes]));
  const visibleBytes = current?.processes.reduce((sum, row) => sum + (row.workingBytes ?? 0), 0);
  const baselineBytes = reference?.processes.reduce((sum, row) => sum + (row.workingBytes ?? 0), 0);
  const change = (bytes: number) => `${bytes > 0 ? '+' : ''}${format(bytes)}`;
  const time = (at: number) => new Date(at).toLocaleTimeString(i18n.language);

  return (
    <div className="grid gap-panel text-body">
      <BrandIntroControls />
      <GuideFlags />
      <PageToolbar>
        <div>
          <h2 className="text-reading font-semibold">{label('title')}</h2>
          <p className="text-caption text-muted-foreground">
            {current && `${time(current.sampledAt)} / ${current.elapsedMs} ms`}
            {reference && ` / ${label('baseline')} ${time(reference.sampledAt)}`}
          </p>
        </div>
        <Toolbar className="gap-compact">
          <Button size="sm" variant="outline" aria-pressed={paused} onClick={() => setPaused((value) => !value)}>
            {paused ? label('resume') : label('pause')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => void read()}>
            {label('refresh')}
          </Button>
          <Button size="sm" variant="outline" disabled={!current} onClick={() => setReference(current)}>
            {label('setBaseline')}
          </Button>
          <Button size="sm" disabled={analyzing} onClick={() => void read(true)}>
            {analyzing ? label('collecting') : label('analyzeHeap')}
          </Button>
        </Toolbar>
      </PageToolbar>
      {error && <Notice tone="error">{error}</Notice>}
      {!current && !error && <PageSkeleton layout="logs" label={label('waiting')} />}
      {current && (
        <>
          <Surface title={label('processMemory')}>
            <p className="px-field pb-control text-caption text-muted-foreground">
              {label('workingSum')} {format(visibleBytes)}
              {baselineBytes != null && ` (${change(visibleBytes - baselineBytes)})`} /{' '}
              {label('processExplanation')}
              {!current.processInfo &&
                ` ${label('osUnavailable')}`}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th scope="col" className={headingCell}>
                      {label('process')}
                    </th>
                    <th scope="col" className={headingCell}>
                      PID
                    </th>
                    <th scope="col" className={`${headingCell} text-end`}>
                      {label('workingSet')}
                    </th>
                    <th scope="col" className={`${headingCell} text-end`}>
                      {label('privateCommit')}
                    </th>
                    {reference && (
                      <th scope="col" className={`${headingCell} text-end`}>
                        {label('workingChange')}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {current.processes.map((row) => {
                    const prior = baseline.has(row.pid) ? baseline.get(row.pid) : 0;
                    const delta = prior == null || row.workingBytes == null ? null : row.workingBytes - prior;
                    return (
                      <tr key={row.pid}>
                        <td className={cell}>
                          <div>{processKinds[row.kind] ?? row.kind}</div>
                          <div className="text-caption text-muted-foreground">{row.name}</div>
                        </td>
                        <td className={`${cell} font-mono`}>{row.pid}</td>
                        <td className={numberCell}>{format(row.workingBytes)}</td>
                        <td className={numberCell}>{format(row.privateBytes)}</td>
                        {reference && <td className={numberCell}>{delta == null ? '–' : change(delta)}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Surface>
          <div className="grid gap-panel @min-[740px]:grid-cols-2">
            <Surface title={label('developmentMemory')}>
              <Facts
                rows={[
                  [
                    label('bunWorkingSet'),
                    format(current.processes.find((row) => row.excluded)?.workingBytes),
                  ],
                  [label('bunHeap'), format(current.runtime.heapUsed)],
                  ['ArrayBuffer', format(current.runtime.arrayBuffers)],
                  [label('rsbuildAssets'), format(current.devAssets?.bytes)],
                ]}
              />
            </Surface>
            {current.go && (
              <Surface title={label('goHost')}>
                <Facts
                  rows={[
                    [label('heapObjects'), format(current.go.heapBytes)],
                    [
                      label('heapReserved'),
                      `${format(current.go.heapReservedBytes)} / ${format(current.go.heapReleasedBytes)}`,
                    ],
                    [label('mappings'), format(current.go.runtimeBytes)],
                    ['Goroutines', current.go.goroutines],
                  ]}
                />
              </Surface>
            )}
            <Surface title={current.runtime.name}>
              <Facts
                rows={[
                  [label('heapUsed'), format(current.runtime.heapUsed)],
                  [label('heapCapacity'), format(current.runtime.heapTotal)],
                  [label('externalMemory'), format(current.runtime.external)],
                  ['ArrayBuffer', format(current.runtime.arrayBuffers)],
                  [
                    label('rolesWorkers'),
                    `${current.runtime.roles} / ${current.runtime.plugins}`,
                  ],
                  [
                    label('cachedPacks'),
                    `${current.runtime.cachedPacks} / ${current.runtime.cachedPackEntries}`,
                  ],
                ]}
              />
            </Surface>
          </div>
          {current.devAssets && (
            <Surface title={label('developmentAssets')}>
              <p className="px-field pb-control text-caption text-muted-foreground">
                {label('assetDescription')}
              </p>
              <Facts
                rows={[
                  [
                    label('fileTotals'),
                    `${current.devAssets.files} / ${format(current.devAssets.bytes)}`,
                  ],
                  ...current.devAssets.largest.map(({ name, bytes }) => [name, format(bytes)] as [string, string]),
                ]}
              />
            </Surface>
          )}
          <Surface title={label('windowsAssets')}>
            <p className="px-field pb-control text-caption text-muted-foreground">
              {label('windowsExplanation')}
            </p>
            <div className="grid gap-px overflow-hidden border-t border-border bg-border @min-[740px]:grid-cols-2">
              {current.windows.map((row) => (
                <div key={row.id} className="min-w-0 bg-card">
                  <h3 className="px-field py-control text-caption font-semibold">
                    {windowKinds[row.kind] ?? row.kind}{' '}
                    <span className="font-mono text-muted-foreground">#{row.id}</span>
                    {!row.visible && (
                      <span className="ms-2 font-normal text-muted-foreground">{label('hidden')}</span>
                    )}
                  </h3>
                  {row.pet ? (
                    <Facts
                      rows={[
                        [
                          label('decodedAssets'),
                          `${format(row.pet.cacheBytes)} / ${format(row.pet.cacheLimit)}`,
                        ],
                        [label('cachedImages'), row.pet.cacheImages],
                        [label('currentFrame'), format(row.pet.frameBytes)],
                      ]}
                    />
                  ) : row.wardrobe ? (
                    <Facts
                      rows={[
                        [
                          label('thumbnails'),
                          `${format(row.wardrobe.thumbnailBytes)} / ${format(row.wardrobe.thumbnailLimit)}`,
                        ],
                        [
                          label('composites'),
                          `${format(row.wardrobe.compositeBytes)} / ${format(row.wardrobe.compositeLimit)}`,
                        ],
                      ]}
                    />
                  ) : (
                    <Facts
                      rows={[
                        ...(row.browserPid
                          ? [[label('webviewProcess'), row.browserPid] as [string, ReactNode]]
                          : []),
                        ...(row.renderer
                          ? ([
                              [
                                label('heapDom'),
                                `${format(row.renderer.heapBytes)} / ${row.renderer.domNodes}`,
                              ],
                              [
                                label('imagesCanvas'),
                                `${format(row.renderer.imageBytes)} (${row.renderer.images}) / ${format(row.renderer.canvasBytes)} (${row.renderer.canvases})`,
                              ],
                            ] as [string, ReactNode][])
                          : ([[label('rendererSample'), '–']] as [string, ReactNode][])),
                      ]}
                    />
                  )}
                </div>
              ))}
            </div>
          </Surface>
        </>
      )}
      {detail && (
        <Surface title={`${label('heapAnalysis')} / ${time(detail.sampledAt)}`}>
          {detail.allocations?.length > 0 && (
            <div className="px-field pb-field">
              <h3 className="mb-tight text-caption font-semibold">{label('goAllocations')}</h3>
              <ul className="divide-y divide-border">
                {detail.allocations.map((row, index) => (
                  <li key={index} className="grid grid-cols-[auto_minmax(0,1fr)] gap-field py-compact text-caption">
                    <span className="font-mono tabular-nums">{format(row.bytes)}</span>
                    <div className="min-w-0 font-mono [overflow-wrap:anywhere]">
                      {row.stack.map((frame, frameIndex) => (
                        <p key={frameIndex} className={frameIndex ? 'text-muted-foreground' : undefined}>
                          {frame}
                        </p>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {detail.heap && (
            <>
              <h3 className="px-field pt-control text-caption font-semibold">
                {label('jscEstimate')}
              </h3>
              <Facts
                rows={[
                  [
                    label('jscMemory'),
                    `${format(detail.heap.bytes)} / ${format(detail.heap.extraBytes)}`,
                  ],
                  [label('objectCount'), detail.heap.objectCount],
                  ...detail.heap.types.map(
                    ({ name, count, bytes }) =>
                      [name, `${format(bytes)} / ${decimal.format(count)}`] as [string, string],
                  ),
                ]}
              />
            </>
          )}
          {!detail.heap && !detail.allocations?.length && (
            <p className="px-field pb-field text-caption text-muted-foreground">
              {label('heapUnavailable')}
            </p>
          )}
        </Surface>
      )}
    </div>
  );
}
