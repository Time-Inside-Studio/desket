import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, FolderOpen, RefreshCw } from 'lucide-react';
import { NativeSwitch } from '../../../shared/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../shared/ui/tooltip';
import { Button } from '../../../shared/ui/button';
import { command } from '../api';

type UpdateState = {
  phase: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'failed';
  automatic: boolean;
  progress: number;
  version?: string;
  notes?: string;
};
type GithubState = { mode: 'auto' | 'official' | 'proxy'; proxies: string[]; cacheDays: number };
type Announcement = { id: string; revision: number; title: string; body: string };

function useUpdate() {
  const { t } = useTranslation();
  const [state, setState] = useState<UpdateState>({ phase: 'idle', automatic: false, progress: 0 });
  useEffect(() => {
    let sequence = 0;
    const refresh = () => {
      const id = ++sequence;
      void command('app-update', { action: 'status' }).then((result) => {
        if (id === sequence && result?.phase) setState(result);
      }).catch(() => {});
    };
    const unsubscribe = window.platform.onAppUpdate?.(refresh);
    refresh();
    return () => {
      sequence++;
      unsubscribe?.();
    };
  }, []);
  const label = {
    idle: '',
    current: t(($) => $['app-update-current']),
    checking: t(($) => $['app-update-checking']),
    available: t(($) => $['app-update-available'], { version: state.version }),
    downloading: t(($) => $['app-update-downloading'], { progress: state.progress }),
    ready: t(($) => $['app-update-ready']),
    failed: t(($) => $['app-update-failed']),
  }[state.phase];
  const act = (action: string, enabled?: boolean) => {
    void command('app-update', { action, enabled }).catch(() => setState((s) => ({ ...s, phase: 'failed' })));
  };
  return { state, label, act };
}

export function UpdateIndicator({ onOpen }: { onOpen: () => void }) {
  const { state, label } = useUpdate();
  if (!state.version) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label={label} onClick={onOpen} className="gap-tight text-primary">
          {state.phase === 'ready' ? <FolderOpen aria-hidden="true" /> : <Download aria-hidden="true" />}
          {state.phase === 'downloading' && <span className="tabular-nums">{state.progress}%</span>}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

export function UpdatePanel() {
  const { t } = useTranslation();
  const { state, label, act } = useUpdate();
  const [github, setGithub] = useState<GithubState>({ mode: 'auto', proxies: [], cacheDays: 7 });
  const [proxyText, setProxyText] = useState('');
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  useEffect(() => {
    void command('app-update', { action: 'github-status' }).then((result) => {
      if (result?.mode) { setGithub(result); setProxyText(result.proxies.join('\n')); }
    }).catch(() => {});
  }, []);
  useEffect(() => {
    void command('app-update', { action: 'announcement-refresh' }).finally(() => {
      void command('app-update', { action: 'announcements', proxies: navigator.language }).then((result) => Array.isArray(result) && setAnnouncements(result)).catch(() => {});
    });
  }, []);
  const setGithubMode = (mode: GithubState['mode']) => {
    void command('app-update', { action: 'github-config', enabled: mode, proxies: proxyText.split(/\s+/).filter(Boolean) })
      .then((result) => result?.mode && setGithub(result)).catch(() => {});
  };
  const busy = state.phase === 'checking' || state.phase === 'downloading';
  return (
    <div className="grid gap-control border-t border-border/75 pt-field">
      {announcements.map((item) => <section key={item.id} className="grid gap-1 rounded-control border border-primary/30 bg-primary/5 p-field">
        <strong>{item.title}</strong><p className="m-0 whitespace-pre-wrap text-body">{item.body}</p>
        <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => {
          void command('app-update', { action: 'announcement-ack', proxies: { id: item.id, revision: item.revision } }).then(() => setAnnouncements((current) => current.filter((entry) => entry.id !== item.id)));
        }}>我知道了</Button>
      </section>)}
      <div className="flex flex-wrap items-center justify-between gap-control">
        <label className="flex items-center gap-control text-body">
          <NativeSwitch checked={state.automatic} onChange={(event) => act('auto', event.currentTarget.checked)} />
          {t(($) => $['app-update-auto'])}
        </label>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => act('check')}>
          <RefreshCw aria-hidden="true" />{t(($) => $['app-update-check'])}
        </Button>
      </div>
      {label && <div role="status" className="text-body">{label}</div>}
      {state.phase === 'downloading' && <progress aria-label={label} className="w-full accent-primary" value={state.progress} max={100} />}
      {state.notes && <p className="m-0 whitespace-pre-wrap text-body text-muted-foreground [overflow-wrap:anywhere]">{state.notes}</p>}
      {state.version && !busy && (state.phase === 'ready' ? (
        <Button type="button" size="sm" className="w-fit" onClick={() => act('reveal')}>
          <FolderOpen aria-hidden="true" />{t(($) => $['app-update-reveal'])}
        </Button>
      ) : (
        <Button type="button" size="sm" className="w-fit" onClick={() => act('download')}>
          <Download aria-hidden="true" />{t(($) => $['app-update-download'])}
        </Button>
      ))}
      <div className="grid gap-control border-t border-border/75 pt-field">
        <label className="grid gap-1 text-body">
          <span>{t(($) => $['github-access-method'])}</span>
          <select className="h-action rounded-control border border-input bg-background px-2" value={github.mode} onChange={(event) => setGithubMode(event.currentTarget.value as GithubState['mode'])}>
            <option value="auto">{t(($) => $['github-access-auto'])}</option><option value="official">{t(($) => $['github-access-official'])}</option><option value="proxy">{t(($) => $['github-access-proxy'])}</option>
          </select>
        </label>
        {github.mode === 'proxy' && <label className="grid gap-1 text-body">
          <span>{t(($) => $['github-access-proxies'])}</span>
          <textarea className="min-h-20 rounded-control border border-input bg-background p-2 font-mono text-caption" value={proxyText} onChange={(event) => setProxyText(event.currentTarget.value)} onBlur={() => setGithubMode(github.mode)} />
        </label>}
        <span className="text-caption text-muted-foreground">{t(($) => $['github-access-cache'], { days: github.cacheDays })}</span>
      </div>
    </div>
  );
}
