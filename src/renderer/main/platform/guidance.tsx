import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  BookOpen,
  Compass,
  Laptop,
  MessageCircle,
  Package,
  RotateCcw,
  Shirt,
  Sparkles,
} from 'lucide-react';
import {
  changeGuide,
  guideModules,
  initialGuide,
  moduleTasks,
  validGuide,
  type GuideAction,
  type GuideModule,
  type GuidePreferences,
  type GuideTask,
} from '../../../shared/contracts/operation-guide';
import { Badge } from '../../shared/ui/badge';
import { Button } from '../../shared/ui/button';
import { Spotlight } from '../../shared/ui/guide';
import { MultilineCopy } from '../../shared/ui/tooltip';
import { command, packageCommand } from './api';

interface Guidance {
  preferences: GuidePreferences | null;
  failed: boolean;
  update: (action: GuideAction) => void;
}
const GuideContext = createContext<Guidance>({ preferences: null, failed: false, update: () => {} });
export const useGuidance = () => useContext(GuideContext);

export function GuideProvider({ editor = false, children }: { editor?: boolean; children: ReactNode }) {
  const [preferences, setPreferences] = useState<GuidePreferences | null>(null);
  const [failed, setFailed] = useState(false);
  const queue = useRef(Promise.resolve());
  const revision = useRef(0);
  const update = (action: GuideAction) => {
    const request = ++revision.current;
    if (action.action !== 'read' && action.action !== 'dev') {
      setPreferences((previous) => changeGuide(previous ?? initialGuide(), action));
    }
    queue.current = queue.current.then(async () => {
      try {
        const next = editor
          ? await packageCommand('character-editor:guide', action)
          : await command('operation-guide', action);
        if (request !== revision.current) return;
        if (!validGuide(next)) throw Error('invalid-guide-response');
        setFailed(false);
        setPreferences(next);
      } catch {
        if (request === revision.current) {
          setFailed(true);
          setPreferences((previous) => previous ?? initialGuide());
        }
      }
    });
  };
  useEffect(() => {
    const refresh = () => update({ action: 'read' });
    refresh();
    if (editor || window.platform?.devMemory) window.addEventListener('focus', refresh);
    return () => {
      revision.current++;
      window.removeEventListener('focus', refresh);
    };
  }, [editor]);
  return <GuideContext.Provider value={{ preferences, failed, update }}>{children}</GuideContext.Provider>;
}

export function TaskGuide({
  task,
  target,
  title,
  children,
}: {
  task: GuideTask;
  target: string;
  title: string;
  children: ReactNode;
}) {
  const { preferences, update } = useGuidance();
  if (!preferences || preferences.home === 'skipped' || preferences.dismissed.includes(task)) return null;
  return (
    <Spotlight
      key={target}
      id={task}
      target={target}
      title={title}
      onDismiss={() => update({ action: 'dismiss', task })}
    >
      {children}
    </Spotlight>
  );
}

export function GuideHelp({
  onReplay,
  onReplayModule,
  onBack,
}: {
  onReplay: () => void;
  onReplayModule?: (module: GuideModule) => void;
  onBack?: () => void;
}) {
  const { t } = useTranslation();
  const { preferences, failed, update } = useGuidance();
  const moduleMeta: Record<
    GuideModule,
    { icon: typeof Package; title: string; desc: string }
  > = {
    install: {
      icon: Package,
      title: t(($) => $['core-guide-module-install-title']),
      desc: t(($) => $['core-guide-module-install-desc']),
    },
    ai: {
      icon: Sparkles,
      title: t(($) => $['core-guide-module-ai-title']),
      desc: t(($) => $['core-guide-module-ai-desc']),
    },
    companion: {
      icon: Shirt,
      title: t(($) => $['core-guide-module-companion-title']),
      desc: t(($) => $['core-guide-module-companion-desc']),
    },
    'long-chat': {
      icon: BookOpen,
      title: t(($) => $['core-guide-module-long-chat-title']),
      desc: t(($) => $['core-guide-module-long-chat-desc']),
    },
    'pure-chat': {
      icon: MessageCircle,
      title: t(($) => $['core-guide-module-pure-chat-title']),
      desc: t(($) => $['core-guide-module-pure-chat-desc']),
    },
    sync: {
      icon: Laptop,
      title: t(($) => $['core-guide-module-sync-title']),
      desc: t(($) => $['core-guide-module-sync-desc']),
    },
  };
  return (
    <section id="page-tutorials" className="page platform-enter grid w-full max-w-[920px] content-start gap-panel pb-8">
      <section className="settings-section-card grid min-w-0 gap-field rounded-panel border border-border bg-card p-inset shadow-raised">
        <div className="flex flex-wrap items-start justify-between gap-field">
          <div className="settings-section-heading min-w-0 flex-[1_1_16rem]">
            <h2 className="flex items-center gap-compact text-heading font-semibold tracking-tight">
              <Compass className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{t(($) => $['core-nav-tutorials'])}</span>
            </h2>
            <MultilineCopy
              text={t(($) => $['core-guide-help'])}
              className="mt-1 max-w-[68ch] text-caption leading-relaxed text-muted-foreground"
            />
            {failed && <p role="alert" className="mt-1 mb-0 text-caption text-destructive">{t(($) => $['core-guide-error'])}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-control">
            {onBack && (
              <Button type="button" size="sm" variant="ghost" onClick={onBack}>
                <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t(($) => $['core-about-back'])}</span>
              </Button>
            )}
            {preferences?.home !== 'skipped' && (
              <Button type="button" size="sm" variant="ghost" onClick={() => update({ action: 'skip' })}>
                {t(($) => $['core-guide-skip'])}
              </Button>
            )}
            <Button id="guide-replay" type="button" size="sm" variant="outline" onClick={onReplay}>
              <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t(($) => $['core-guide-replay'])}</span>
            </Button>
          </div>
        </div>

        {onReplayModule && (
          <div className="grid gap-control border-t border-border/75 pt-field">
            <span className="text-caption font-medium text-muted-foreground">
              {t(($) => $['core-guide-modules-heading'])}
            </span>
            <div className="grid gap-control @min-[520px]:grid-cols-2 @min-[820px]:grid-cols-3">
              {guideModules.map((mod) => {
                const meta = moduleMeta[mod];
                const Icon = meta.icon;
                const done =
                  !!preferences &&
                  moduleTasks[mod].every((task) => preferences.dismissed.includes(task));
                return (
                  <div
                    key={mod}
                    className="flex flex-col justify-between gap-field rounded-control border border-border/80 bg-surface-subtle/45 p-field"
                  >
                    <div className="grid gap-tight">
                      <div className="flex items-center justify-between gap-compact">
                        <span className="inline-flex min-w-0 items-center gap-compact text-body font-semibold text-foreground">
                          <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                          <span className="truncate">{meta.title}</span>
                        </span>
                        <Badge variant={done ? 'secondary' : 'outline'}>
                          {done
                            ? t(($) => $['core-guide-module-done'])
                            : t(($) => $['core-guide-module-pending'])}
                        </Badge>
                      </div>
                      <MultilineCopy text={meta.desc} className="text-caption leading-relaxed text-muted-foreground" />
                    </div>
                    <Button
                      type="button"
                      size="compact"
                      variant="outline"
                      className="w-fit gap-1.5"
                      onClick={() => onReplayModule(mod)}
                    >
                      <RotateCcw className="size-3 shrink-0" aria-hidden="true" />
                      <span>{t(($) => $['core-guide-module-replay'])}</span>
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </section>
  );
}
