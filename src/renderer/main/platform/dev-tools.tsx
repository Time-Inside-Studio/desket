import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { useTranslation } from 'react-i18next';
import { Button } from '../../shared/ui/button';
import type { MemorySnapshot } from './dev-memory-types';

const mib = 1024 * 1024;
const cell = 'px-3 py-2 border-b border-border align-top';
const headingCell = `${cell} text-start text-xs font-medium text-muted-foreground`;
const numberCell = `${cell} text-end font-mono tabular-nums whitespace-nowrap`;

function Surface({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground">
      <h2 className="px-3 py-2 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 px-3 pb-3 text-xs">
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
  const { i18n } = useTranslation();
  const zh = i18n.language.startsWith('zh');
  const label = (chinese: string, english: string) => (zh ? chinese : english);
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
    go: label('Go 宿主', 'Go host'),
    runtime: current?.runtime.name ?? label('业务进程', 'Runtime'),
    webview: label('WebView 主进程', 'WebView browser'),
    'webview-child': label('WebView 子进程', 'WebView child'),
    'webview-content': label('WebView 内容进程', 'WebView content process'),
    renderer: label('Web 渲染进程', 'Web renderer'),
    plugin: label('插件 Worker', 'Plugin worker'),
    gpu: label('GPU 进程', 'GPU process'),
    child: label('子进程', 'Child process'),
  };
  const windowKinds: Record<string, string> = {
    platform: label('平台', 'Platform'),
    pet: label('桌宠', 'Pet'),
    toolbar: label('悬浮菜单', 'Floating menu'),
    'native-wardrobe': label('角色衣柜', 'Wardrobe'),
    panel: label('角色面板', 'Role panel'),
    mini: label('快捷聊天', 'Quick chat'),
    'long-chat': label('聊天窗口', 'Chat'),
    speech: label('台词气泡', 'Speech'),
    scene: label('场景', 'Scene'),
    bath: label('浴室', 'Bath'),
    'file-search': label('文件查找', 'File search'),
    'scenario-stage': label('剧情舞台', 'Scenario stage'),
  };
  const baseline = new Map<number, number | null>(reference?.processes.map((row) => [row.pid, row.workingBytes]));
  const visibleBytes = current?.processes.reduce((sum, row) => sum + (row.workingBytes ?? 0), 0);
  const baselineBytes = reference?.processes.reduce((sum, row) => sum + (row.workingBytes ?? 0), 0);
  const change = (bytes: number) => `${bytes > 0 ? '+' : ''}${format(bytes)}`;
  const time = (at: number) => new Date(at).toLocaleTimeString(i18n.language);

  return (
    <div className="grid gap-(--panel-gap) text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{label('内存监控', 'Memory monitor')}</h2>
          <p className="text-xs text-muted-foreground">
            {current && `${time(current.sampledAt)} · ${current.elapsedMs} ms`}
            {reference && ` · ${label('基线', 'Baseline')} ${time(reference.sampledAt)}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" aria-pressed={paused} onClick={() => setPaused((value) => !value)}>
            {paused ? label('继续采样', 'Resume') : label('暂停采样', 'Pause')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => void read()}>
            {label('刷新', 'Refresh')}
          </Button>
          <Button size="sm" variant="outline" disabled={!current} onClick={() => setReference(current)}>
            {label('设为基线', 'Set baseline')}
          </Button>
          <Button size="sm" disabled={analyzing} onClick={() => void read(true)}>
            {analyzing ? label('采集中…', 'Collecting…') : label('分析堆内存', 'Analyze heap')}
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!current && !error && <PageSkeleton layout="logs" label={label('等待采样', 'Waiting for sample')} />}
      {current && (
        <>
          <Surface title={label('应用侧进程内存', 'Application process memory')}>
            <p className="px-3 pb-2 text-xs text-muted-foreground">
              {label('应用侧工作集之和', 'Application working-set sum')} {format(visibleBytes)}
              {baselineBytes != null && ` (${change(visibleBytes - baselineBytes)})`} ·{' '}
              {label(
                'Bun 运行时与 Rsbuild 共用一个进程，工作集完整计入。可单独测到的 Rsbuild 产物缓存会单独列出。多进程共享页可能重复计入。',
                'Bun runtime and Rsbuild share one process, so its full working set is included. Separately measurable Rsbuild assets are shown below. Shared pages can appear in multiple process working sets.',
              )}
              {!current.processInfo &&
                ` ${label('系统进程数据暂不可用。', 'OS process data is temporarily unavailable.')}`}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th scope="col" className={headingCell}>
                      {label('进程', 'Process')}
                    </th>
                    <th scope="col" className={headingCell}>
                      PID
                    </th>
                    <th scope="col" className={`${headingCell} text-end`}>
                      {label('工作集', 'Working set')}
                    </th>
                    <th scope="col" className={`${headingCell} text-end`}>
                      {label('私有提交', 'Private commit')}
                    </th>
                    {reference && (
                      <th scope="col" className={`${headingCell} text-end`}>
                        {label('工作集变化', 'Working-set change')}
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
                          <div className="text-xs text-muted-foreground">{row.name}</div>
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
          <div className="grid gap-(--panel-gap) @min-[740px]:grid-cols-2">
            <Surface title={label('Bun / Rsbuild 开发内存', 'Bun / Rsbuild development memory')}>
              <Facts
                rows={[
                  [
                    label('Bun 工作集', 'Bun working set'),
                    format(current.processes.find((row) => row.excluded)?.workingBytes),
                  ],
                  [label('Bun JS 堆', 'Bun JS heap'), format(current.runtime.heapUsed)],
                  ['ArrayBuffer', format(current.runtime.arrayBuffers)],
                  [label('Rsbuild 产物缓存', 'Rsbuild assets'), format(current.devAssets?.bytes)],
                ]}
              />
            </Surface>
            {current.go && (
              <Surface title={label('Go 宿主', 'Go host')}>
                <Facts
                  rows={[
                    [label('堆对象', 'Heap objects'), format(current.go.heapBytes)],
                    [
                      label('堆保留 / 已归还', 'Heap reserved / released'),
                      `${format(current.go.heapReservedBytes)} / ${format(current.go.heapReleasedBytes)}`,
                    ],
                    [label('运行时映射', 'Runtime mappings'), format(current.go.runtimeBytes)],
                    ['Goroutines', current.go.goroutines],
                  ]}
                />
              </Surface>
            )}
            <Surface title={current.runtime.name}>
              <Facts
                rows={[
                  [label('JS 堆用量', 'JS heap used'), format(current.runtime.heapUsed)],
                  [label('JS 堆空间容量', 'Managed heap capacity'), format(current.runtime.heapTotal)],
                  [label('堆外内存', 'External memory'), format(current.runtime.external)],
                  ['ArrayBuffer', format(current.runtime.arrayBuffers)],
                  [
                    label('桌宠角色 / 插件 Worker', 'Pet roles / plugin workers'),
                    `${current.runtime.roles} / ${current.runtime.plugins}`,
                  ],
                  [
                    label('角色包缓存 / 清单条目', 'Cached packs / manifest entries'),
                    `${current.runtime.cachedPacks} / ${current.runtime.cachedPackEntries}`,
                  ],
                ]}
              />
            </Surface>
          </div>
          {current.devAssets && (
            <Surface title={label('Rsbuild 开发产物', 'Rsbuild development assets')}>
              <p className="px-3 pb-2 text-xs text-muted-foreground">
                {label('构建统计列出的文件大小。', 'File sizes reported by the build.')}
              </p>
              <Facts
                rows={[
                  [
                    label('文件数量 / 总大小', 'Files / total size'),
                    `${current.devAssets.files} / ${format(current.devAssets.bytes)}`,
                  ],
                  ...current.devAssets.largest.map(({ name, bytes }) => [name, format(bytes)] as [string, string]),
                ]}
              />
            </Surface>
          )}
          <Surface title={label('窗口与素材', 'Windows and assets')}>
            <p className="px-3 pb-2 text-xs text-muted-foreground">
              {label(
                'WebView 的 JS 堆读数可能由多个窗口共享。位图用量按 RGBA 像素估算。',
                'WebView windows can share a JS heap. Bitmap sizes use an RGBA pixel estimate.',
              )}
            </p>
            <div className="grid gap-px overflow-hidden border-t border-border bg-border @min-[740px]:grid-cols-2">
              {current.windows.map((row) => (
                <div key={row.id} className="min-w-0 bg-card">
                  <h3 className="px-3 py-2 text-xs font-semibold">
                    {windowKinds[row.kind] ?? row.kind}{' '}
                    <span className="font-mono text-muted-foreground">#{row.id}</span>
                    {!row.visible && (
                      <span className="ms-2 font-normal text-muted-foreground">{label('已隐藏', 'Hidden')}</span>
                    )}
                  </h3>
                  {row.pet ? (
                    <Facts
                      rows={[
                        [
                          label('解码素材缓存 / 上限', 'Decoded assets / cache target'),
                          `${format(row.pet.cacheBytes)} / ${format(row.pet.cacheLimit)}`,
                        ],
                        [label('缓存图片', 'Cached images'), row.pet.cacheImages],
                        [label('当前帧', 'Current frame'), format(row.pet.frameBytes)],
                      ]}
                    />
                  ) : row.wardrobe ? (
                    <Facts
                      rows={[
                        [
                          label('缩略图位图 / 上限', 'Thumbnail bitmaps / limit'),
                          `${format(row.wardrobe.thumbnailBytes)} / ${format(row.wardrobe.thumbnailLimit)}`,
                        ],
                        [
                          label('合成图缓存 / 上限', 'Composite cache / limit'),
                          `${format(row.wardrobe.compositeBytes)} / ${format(row.wardrobe.compositeLimit)}`,
                        ],
                      ]}
                    />
                  ) : (
                    <Facts
                      rows={[
                        ...(row.browserPid
                          ? [[label('WebView 进程', 'WebView process'), row.browserPid] as [string, ReactNode]]
                          : []),
                        ...(row.renderer
                          ? ([
                              [
                                label('JS 堆 / DOM 元素', 'JS heap / DOM elements'),
                                `${format(row.renderer.heapBytes)} / ${row.renderer.domNodes}`,
                              ],
                              [
                                label('图片 / 画布', 'Images / canvases'),
                                `${format(row.renderer.imageBytes)} (${row.renderer.images}) / ${format(row.renderer.canvasBytes)} (${row.renderer.canvases})`,
                              ],
                            ] as [string, ReactNode][])
                          : ([[label('浏览器采样', 'Renderer sample'), '–']] as [string, ReactNode][])),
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
        <Surface title={`${label('堆分析', 'Heap analysis')} · ${time(detail.sampledAt)}`}>
          {detail.allocations?.length > 0 && (
            <div className="px-3 pb-3">
              <h3 className="mb-1 text-xs font-semibold">{label('Go 存活分配采样', 'Sampled live Go allocations')}</h3>
              <ul className="divide-y divide-border">
                {detail.allocations.map((row, index) => (
                  <li key={index} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 py-1.5 text-xs">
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
              <h3 className="px-3 pt-2 text-xs font-semibold">
                {label('JavaScriptCore 对象大小估算', 'Estimated JavaScriptCore object sizes')}
              </h3>
              <Facts
                rows={[
                  [
                    label('JavaScriptCore 堆 / 额外内存', 'JavaScriptCore heap / extra memory'),
                    `${format(detail.heap.bytes)} / ${format(detail.heap.extraBytes)}`,
                  ],
                  [label('对象总数', 'Object count'), detail.heap.objectCount],
                  ...detail.heap.types.map(
                    ({ name, count, bytes }) =>
                      [name, `${format(bytes)} · ${decimal.format(count)}`] as [string, string],
                  ),
                ]}
              />
            </>
          )}
          {!detail.heap && !detail.allocations?.length && (
            <p className="px-3 pb-3 text-xs text-muted-foreground">
              {label('当前运行引擎暂未返回堆明细。', 'Heap details are unavailable for this engine.')}
            </p>
          )}
        </Surface>
      )}
    </div>
  );
}
