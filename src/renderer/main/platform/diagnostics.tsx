import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowLeft, Download, FileSearch, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { Badge } from '../../shared/ui/badge';
import { Button } from '../../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/dialog';
import { Input } from '../../shared/ui/input';
import { NativeSelect } from '../../shared/ui/native-select';

type LogEvent = {
  eventId: string;
  utcTime: string;
  code: string;
  module: string;
  level: string;
  status: string;
  process?: string;
  buildId?: string;
  traceId?: string;
  incidentId?: string;
  instanceId?: string;
  characterId?: string;
  packageId?: string;
  packageVersion?: string;
  details?: Record<string, unknown>;
  error?: { code?: string; type?: string; stack?: string[]; fileHash?: string; reference?: string };
};
type LogResult = { events: LogEvent[]; next?: string | null; gaps?: string[]; health?: Record<string, any> };
type Run = { runId: string; startedAt: string; lastAt: string; errors: number; stopped: boolean; outcome: string };
type Overview = { runId: string; runs: Run[]; incidents: LogEvent[]; health: Record<string, any>; gaps: string[] };
type Selection = {
  runId?: string;
  level?: string;
  module?: string;
  code?: string;
  characterId?: string;
  packageId?: string;
  instanceId?: string;
  from?: string;
  to?: string;
  traceId?: string;
  incidentId?: string;
};
type ExportReport = {
  token: string;
  createdAt: string;
  events: LogEvent[];
  gaps: string[];
  incidentId?: string;
  traceId?: string;
};

async function diagnostics(command: string, input: unknown = {}) {
  const result = await window.platform.diagnostics(command, input);
  if (result?.error) throw Error(result.error);
  return result;
}

export default function Diagnostics({
  initialTrace = '',
  initialIncident = '',
}: {
  initialTrace?: string;
  initialIncident?: string;
}) {
  const { i18n } = useTranslation();
  const traditional = /^zh-(?:HK|TW)/i.test(i18n.language);
  const zh = i18n.language.startsWith('zh');
  const text = useCallback(
    (simplified: string, english: string, alternate = simplified) =>
      zh ? (traditional ? alternate : simplified) : english,
    [traditional, zh],
  );
  const [overview, setOverview] = useState<Overview>();
  const [result, setResult] = useState<LogResult>({ events: [] });
  const [selection, setSelection] = useState<Selection>(
    initialIncident ? { incidentId: initialIncident } : initialTrace ? { traceId: initialTrace } : {},
  );
  const [search, setSearch] = useState('');
  const [identityType, setIdentityType] = useState<'characterId' | 'packageId' | 'instanceId'>('characterId');
  const [identity, setIdentity] = useState('');
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<ExportReport | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const generation = ++request.current;
    setBusy(true);
    try {
      let summary: Overview, rows: LogResult;
      if (selection.incidentId || selection.traceId) {
        [summary, rows] = await Promise.all([
          diagnostics('overview'),
          selection.incidentId
            ? diagnostics('incident', { incidentId: selection.incidentId })
            : diagnostics('trace', { traceId: selection.traceId }),
        ]);
      } else {
        const snapshot = await diagnostics('snapshot', { ...selection, limit: 200 });
        summary = snapshot.overview;
        rows = snapshot;
      }
      if (generation === request.current) {
        setOverview(summary);
        setResult(rows);
        setMessage('');
      }
    } catch (error) {
      if (generation === request.current)
        setMessage(
          error instanceof Error ? error.message : text('日志暂时不可用', 'Logs are unavailable', '日誌暫時無法使用'),
        );
    } finally {
      if (generation === request.current) setBusy(false);
    }
  }, [selection, text]);
  useEffect(() => {
    void load();
    return () => {
      request.current++;
    };
  }, [load]);

  const exportFilter = useMemo(() => {
    if (selection.incidentId) return { incidentId: selection.incidentId };
    if (selection.traceId) return { traceId: selection.traceId };
    const { runId, level, module, from, to, code, characterId, packageId, instanceId } = selection;
    return {
      ...(runId ? { runId } : {}),
      ...(level ? { level } : {}),
      ...(module ? { module } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(code ? { code } : {}),
      ...(characterId ? { characterId } : {}),
      ...(packageId ? { packageId } : {}),
      ...(instanceId ? { instanceId } : {}),
    };
  }, [selection]);
  const date = useCallback(
    (value: string) => {
      const parsed = new Date(value);
      return Number.isNaN(parsed.valueOf()) ? value : parsed.toLocaleString(i18n.language, { hour12: false });
    },
    [i18n.language],
  );
  const openSearch = (event: FormEvent) => {
    event.preventDefault();
    const value = search.trim();
    if (/^DSK-[A-Z0-9]{8}$/i.test(value)) setSelection({ incidentId: value.toUpperCase() });
    else if (/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))
      setSelection({ traceId: value.toLowerCase() });
    else if (/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/.test(value)) setSelection({ code: value });
    else
      setMessage(
        text(
          '请输入问题编号、追踪编号或事件代码。',
          'Enter an incident ID, trace ID or event code.',
          '請輸入問題編號、追蹤編號或事件代碼。',
        ),
      );
  };
  const filterIdentity = (event: FormEvent) => {
    event.preventDefault();
    const raw = identity.trim(),
      value = identityType === 'instanceId' ? raw.toLowerCase() : raw;
    if (
      value &&
      !(
        identityType === 'instanceId'
          ? /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
          : /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/
      ).test(value)
    ) {
      setMessage(text('请输入有效的标识。', 'Enter a valid identifier.', '請輸入有效的標識。'));
      return;
    }
    setSelection({
      ...selection,
      incidentId: undefined,
      traceId: undefined,
      characterId: undefined,
      packageId: undefined,
      instanceId: undefined,
      [identityType]: value || undefined,
    });
  };
  const createPreview = async () => {
    setBusy(true);
    try {
      setPreview(await diagnostics('export-preview', exportFilter));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Export unavailable');
    } finally {
      setBusy(false);
    }
  };
  const exportReport = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const saved = await diagnostics('export', { token: preview.token });
      if (!saved.cancelled) {
        setPreview(null);
        setMessage(text('诊断包已导出。', 'Diagnostics exported.', '診斷包已匯出。'));
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Export unavailable');
    } finally {
      setBusy(false);
    }
  };
  const loadMore = async () => {
    if (!result.next || selection.incidentId || selection.traceId) return;
    setBusy(true);
    try {
      const next: LogResult = await diagnostics('query', { ...selection, before: result.next, limit: 200 });
      setResult((previous) => ({ ...next, events: [...previous.events, ...next.events] }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Logs unavailable');
    } finally {
      setBusy(false);
    }
  };
  const clearHistory = async () => {
    setBusy(true);
    try {
      const cleared = await diagnostics('clear', selection.runId ? { runId: selection.runId } : {});
      if (!cleared.cancelled) {
        setSelection({});
        setMessage(
          text(
            `已清理 ${cleared.deleted} 个历史记录目录。`,
            `Cleared ${cleared.deleted} historical log directories.`,
            `已清理 ${cleared.deleted} 個歷史記錄目錄。`,
          ),
        );
        await load();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Clear unavailable');
    } finally {
      setBusy(false);
    }
  };
  const switchLevel = async () => {
    setBusy(true);
    try {
      await diagnostics('settings', { level: overview?.health.debugUntil ? 'info' : 'debug' });
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Settings unavailable');
    } finally {
      setBusy(false);
    }
  };
  const copyIncident = async () => {
    if (!selection.incidentId) return;
    try {
      await diagnostics('copy-incident', { incidentId: selection.incidentId });
      setMessage(text('问题信息已复制。', 'Incident details copied.', '問題資料已複製。'));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Copy unavailable');
    }
  };
  const descriptions: Record<string, [string, string, string]> = {
    'operation.started': ['操作开始', 'Operation started', '操作開始'],
    'operation.finished': ['操作结束', 'Operation finished', '操作結束'],
    'package.preview.started': ['开始预览资源包', 'Package preview started', '開始預覽資源包'],
    'package.inspect.completed': ['资源包校验完成', 'Package verified', '資源包驗證完成'],
    'package.resource.failed': ['资源文件校验失败', 'Package resource failed', '資源檔案驗證失敗'],
    'package.dependencies.resolved': ['依赖解析完成', 'Dependencies resolved', '依賴解析完成'],
    'package.transaction.started': ['安装事务开始', 'Installation transaction started', '安裝事務開始'],
    'package.transaction.committed': ['安装记录已提交', 'Installation committed', '安裝記錄已提交'],
    'package.transaction.failed': ['安装事务失败', 'Installation transaction failed', '安裝事務失敗'],
    'package.transaction.recovered': ['安装事务已恢复', 'Installation recovered', '安裝事務已恢復'],
    'instance.start.requested': ['请求启动桌宠', 'Pet start requested', '請求啟動桌寵'],
    'instance.start.rejected': ['启动请求未通过', 'Pet start rejected', '啟動請求未通過'],
    'instance.package.validated': ['角色资源校验完成', 'Character resources verified', '角色資源驗證完成'],
    'instance.phase.changed': ['角色状态发生变化', 'Character state changed', '角色狀態發生變化'],
    'instance.first-frame.rendered': ['桌宠首帧已就绪', 'First pet frame rendered', '桌寵首幀已就緒'],
    'instance.start.failed': ['桌宠启动失败', 'Pet startup failed', '桌寵啟動失敗'],
    'native.render.failed': ['桌宠画面加载失败', 'Pet rendering failed', '桌寵畫面載入失敗'],
    'native.render.recovered': ['桌宠画面已恢复', 'Pet rendering recovered', '桌寵畫面已恢復'],
    'plugin.worker.exited': ['插件进程已退出', 'Plugin process exited', '外掛程式已結束'],
    'renderer.error': ['页面发生错误', 'Page error', '頁面發生錯誤'],
  };
  const eventTitle = (row: LogEvent) => {
    const label = descriptions[row.code];
    return label ? text(label[0], label[1], label[2]) : row.code;
  };
  const gaps = [...new Set([...(overview?.gaps || []), ...(result.gaps || [])])];
  const previousRun = overview?.runs.find((run) => run.runId !== overview.runId);

  return (
    <section className="page platform-enter mx-auto grid min-w-0 max-w-[1180px] gap-5 pb-8" id="page-diagnostics">
      <div className="grid gap-3 rounded-xl border border-border bg-card p-5 sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <ShieldCheck className="size-4" /> {text('本机诊断', 'Local diagnostics', '本機診斷')}
          </div>
          <h2 className="text-xl font-semibold tracking-tight">
            {text('找到问题发生的过程', 'Follow what happened', '找出問題發生的過程')}
          </h2>
          <p className="mt-1 max-w-[64ch] text-sm leading-6 text-muted-foreground">
            {text(
              '查看操作、状态变化与错误的关联记录。导出前可以检查分享内容。',
              'Review related actions, state changes and errors. Inspect the report before sharing.',
              '查看操作、狀態變化與錯誤的關聯記錄。匯出前可以檢查分享內容。',
            )}
          </p>
        </div>
        <Button onClick={() => void createPreview()} disabled={busy}>
          <Download />
          {text('导出诊断包', 'Export diagnostics', '匯出診斷包')}
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">{text('历史会话', 'Sessions', '歷史工作階段')}</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">{overview?.runs.length ?? '–'}</div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">{text('近期问题', 'Recent incidents', '近期問題')}</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">{overview?.incidents.length ?? '–'}</div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">{text('记录状态', 'Recording', '記錄狀態')}</div>
          <div className="mt-1 flex items-center gap-2 text-sm font-medium">
            <span className={`size-2 rounded-full ${gaps.length ? 'bg-amber-500' : 'bg-emerald-500'}`} />
            {gaps.length
              ? text('部分记录受影响', 'Some evidence is missing', '部分記錄受影響')
              : text('正常', 'Healthy', '正常')}
          </div>
        </div>
      </div>

      {!!overview?.incidents.length && !selection.incidentId && !selection.traceId && (
        <div className="rounded-lg border border-border bg-card p-4">
          <h3 className="mb-3 text-sm font-semibold">{text('最近的问题', 'Recent incidents', '最近的問題')}</h3>
          <div className="flex flex-wrap gap-2">
            {overview.incidents.slice(0, 6).map((row) => (
              <Button
                key={row.eventId}
                size="sm"
                variant="outline"
                onClick={() => setSelection({ incidentId: row.incidentId })}
              >
                <AlertTriangle className="size-3.5" />
                {row.incidentId}
              </Button>
            ))}
          </div>
        </div>
      )}
      {previousRun && ['failed', 'interrupted'].includes(previousRun.outcome) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4" />
            {previousRun.outcome === 'failed'
              ? text(
                  '上次运行记录了启动或进程故障。',
                  'The previous session recorded a startup or process failure.',
                  '上次執行記錄了啟動或程序故障。',
                )
              : text(
                  '上次运行记录尚无结束事件。',
                  'The previous session has no closing event.',
                  '上次執行記錄尚無結束事件。',
                )}
          </span>
          <Button size="sm" variant="outline" onClick={() => setSelection({ runId: previousRun.runId })}>
            {text('查看记录', 'View session', '查看記錄')}
          </Button>
        </div>
      )}
      {!!gaps.length && (
        <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
          {text('部分日志可能缺失：', 'Some evidence may be missing: ', '部分日誌可能缺失：')}
          {gaps.join(', ')}
        </p>
      )}
      {message && (
        <p role="status" className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
          {message}
        </p>
      )}

      <div className="rounded-lg border border-border bg-card">
        <div className="grid gap-3 border-b border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold">{text('事件时间线', 'Event timeline', '事件時間線')}</h3>
              <p className="text-xs text-muted-foreground">
                {text(
                  '按时间倒序显示，展开事件查看详情。',
                  'Newest first. Expand an event to inspect it.',
                  '按時間倒序顯示，展開事件查看詳情。',
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="ghost" onClick={() => void load()} disabled={busy}>
                <RefreshCw />
                {text('刷新', 'Refresh', '重新整理')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void switchLevel()} disabled={busy}>
                {overview?.health.debugUntil
                  ? text('关闭详细记录', 'End debug logging', '關閉詳細記錄')
                  : text('详细记录 30 分钟', 'Debug for 30 minutes', '詳細記錄 30 分鐘')}
              </Button>
            </div>
          </div>
          <form onSubmit={openSearch} className="flex flex-wrap gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted-foreground" />
              <Input
                className="ps-9"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={text(
                  '问题编号、追踪编号或事件代码',
                  'Incident ID, trace ID or event code',
                  '問題編號、追蹤編號或事件代碼',
                )}
                aria-label={text(
                  '问题编号、追踪编号或事件代码',
                  'Incident ID, trace ID or event code',
                  '問題編號、追蹤編號或事件代碼',
                )}
              />
            </div>
            <Button type="submit" variant="outline">
              {text('查找', 'Find', '尋找')}
            </Button>
            <NativeSelect
              aria-label={text('运行会话', 'Session', '工作階段')}
              value={selection.runId || ''}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  runId: event.target.value || undefined,
                  incidentId: undefined,
                  traceId: undefined,
                })
              }
            >
              <option value="">{text('所有会话', 'All sessions', '所有工作階段')}</option>
              {overview?.runs.map((run) => (
                <option key={run.runId} value={run.runId}>
                  {date(run.startedAt)}
                  {run.runId === overview.runId ? ` · ${text('当前', 'current', '目前')}` : ''}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect
              aria-label={text('日志等级', 'Severity', '日誌等級')}
              value={selection.level || ''}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  level: event.target.value || undefined,
                  incidentId: undefined,
                  traceId: undefined,
                })
              }
            >
              <option value="">{text('所有等级', 'All levels', '所有等級')}</option>
              <option value="error">ERROR</option>
              <option value="fatal">FATAL</option>
              <option value="warn">WARN</option>
              <option value="info">INFO</option>
              <option value="debug">DEBUG</option>
            </NativeSelect>
            <NativeSelect
              aria-label={text('业务模块', 'Module', '業務模組')}
              value={selection.module || ''}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  module: event.target.value || undefined,
                  incidentId: undefined,
                  traceId: undefined,
                })
              }
            >
              <option value="">{text('所有模块', 'All modules', '所有模組')}</option>
              {[
                'host',
                'runtime',
                'platform',
                'package',
                'instance',
                'render',
                'interaction',
                'storage',
                'plugin',
                'settings',
                'chat',
                'model',
                'bot',
                'task',
                'rpc',
                'renderer',
              ].map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </NativeSelect>
            <Input
              className="w-auto"
              type="datetime-local"
              aria-label={text('开始时间', 'From', '開始時間')}
              value={selection.from || ''}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  from: event.target.value || undefined,
                  incidentId: undefined,
                  traceId: undefined,
                })
              }
            />
            <Input
              className="w-auto"
              type="datetime-local"
              aria-label={text('结束时间', 'To', '結束時間')}
              value={selection.to || ''}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  to: event.target.value || undefined,
                  incidentId: undefined,
                  traceId: undefined,
                })
              }
            />
          </form>
          <form onSubmit={filterIdentity} className="flex flex-wrap gap-2">
            <NativeSelect
              aria-label={text('标识类型', 'Identifier type', '標識類型')}
              value={identityType}
              onChange={(event) => setIdentityType(event.target.value as typeof identityType)}
            >
              <option value="characterId">{text('角色 ID', 'Character ID', '角色 ID')}</option>
              <option value="packageId">{text('资源包 ID', 'Package ID', '資源包 ID')}</option>
              <option value="instanceId">{text('实例 ID', 'Instance ID', '實例 ID')}</option>
            </NativeSelect>
            <Input
              className="min-w-[180px] flex-1"
              value={identity}
              onChange={(event) => setIdentity(event.target.value)}
              aria-label={text('标识', 'Identifier', '標識')}
              placeholder={text('输入标识进行筛选', 'Filter by identifier', '輸入標識進行篩選')}
            />
            <Button type="submit" variant="outline">
              {text('筛选', 'Filter', '篩選')}
            </Button>
            {(selection.code || selection.characterId || selection.packageId || selection.instanceId) && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setSelection({});
                  setIdentity('');
                  setSearch('');
                }}
              >
                {text('清除筛选', 'Clear filters', '清除篩選')}
              </Button>
            )}
          </form>
          {(selection.traceId || selection.incidentId) && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setSelection({})}>
                <ArrowLeft />
                {text('返回全部事件', 'All events', '返回所有事件')}
              </Button>
              <span className="break-all font-mono text-xs text-muted-foreground">
                {selection.incidentId || selection.traceId}
              </span>
              {selection.incidentId && (
                <Button size="sm" variant="ghost" onClick={() => void copyIncident()}>
                  {text('复制问题信息', 'Copy incident', '複製問題資料')}
                </Button>
              )}
            </div>
          )}
        </div>
        {result.events.length ? (
          <ol className="divide-y divide-border">
            {result.events.map((row) => (
              <li key={row.eventId} className="px-4 py-3">
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span
                      className={`size-2 shrink-0 rounded-full ${row.level === 'error' || row.level === 'fatal' ? 'bg-red-500' : row.level === 'warn' ? 'bg-amber-500' : 'bg-emerald-500'}`}
                    />
                    <span className="font-medium [overflow-wrap:anywhere]">{eventTitle(row)}</span>
                    <Badge variant="outline">{row.module}</Badge>
                    {typeof row.details?.operation === 'string' && (
                      <span className="font-mono text-xs text-muted-foreground">{row.details.operation}</span>
                    )}
                    {row.incidentId && <span className="font-mono text-xs text-destructive">{row.incidentId}</span>}
                    <time className="ms-auto text-xs tabular-nums text-muted-foreground">{date(row.utcTime)}</time>
                  </summary>
                  <div className="ms-5 mt-3 grid gap-2 text-xs text-muted-foreground">
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      <span>{row.code}</span>
                      <span>{row.status}</span>
                      {row.process && <span>{row.process}</span>}
                      {row.characterId && <span>{row.characterId}</span>}
                      {row.packageId && (
                        <span>
                          {row.packageId} {row.packageVersion}
                        </span>
                      )}
                    </div>
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-foreground">
                      {JSON.stringify(
                        {
                          details: row.details,
                          error: row.error,
                          instanceId: row.instanceId,
                          traceId: row.traceId,
                          buildId: row.buildId,
                        },
                        null,
                        2,
                      )}
                    </pre>
                    {row.traceId && !selection.traceId && !selection.incidentId && (
                      <div>
                        <Button size="sm" variant="outline" onClick={() => setSelection({ traceId: row.traceId })}>
                          <FileSearch />
                          {text('查看完整链路', 'View trace', '查看完整鏈路')}
                        </Button>
                      </div>
                    )}
                  </div>
                </details>
              </li>
            ))}
          </ol>
        ) : busy ? (
          <PageSkeleton layout="logs" label={text('正在读取…', 'Loading…', '正在讀取…')} />
        ) : (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            {text('当前范围没有事件。', 'No events in this selection.', '目前範圍沒有事件。')}
          </p>
        )}
        {result.next && !selection.incidentId && !selection.traceId && (
          <div className="border-t border-border p-3 text-center">
            <Button variant="outline" size="sm" onClick={() => void loadMore()} disabled={busy}>
              {text('加载更早记录', 'Load older events', '載入更早記錄')}
            </Button>
          </div>
        )}
      </div>
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" onClick={() => void clearHistory()} disabled={busy}>
          {text('清理历史日志', 'Clear historical logs', '清理歷史日誌')}
        </Button>
      </div>

      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{text('检查诊断包', 'Review diagnostics', '檢查診斷包')}</DialogTitle>
            <DialogDescription>
              {text(
                '以下是将要分享的事件。档案和实例标识已匿名化，预览保留 5 分钟。',
                'These events will be shared. Profile and instance IDs are anonymized; this preview is available for 5 minutes.',
                '以下是將要分享的事件。檔案和實例標識已匿名化，預覽保留 5 分鐘。',
              )}
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm">
            {text(
              `包含 ${preview?.events.length ?? 0} 条事件`,
              `${preview?.events.length ?? 0} events`,
              `包含 ${preview?.events.length ?? 0} 個事件`,
            )}
            {preview?.gaps.length ? ` · ${preview.gaps.join(', ')}` : ''}
          </p>
          <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">
            {JSON.stringify(preview?.events, null, 2)}
          </pre>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>
              {text('返回', 'Back', '返回')}
            </Button>
            <Button onClick={() => void exportReport()} disabled={busy}>
              <Download />
              {text('选择位置并导出', 'Choose location and export', '選擇位置並匯出')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
