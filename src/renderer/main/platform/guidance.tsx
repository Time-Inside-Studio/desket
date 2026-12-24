import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  changeGuide,
  initialGuide,
  validGuide,
  type GuideAction,
  type GuidePreferences,
  type GuideTask,
} from '../../../shared/contracts/operation-guide';
import { Button } from '../../shared/ui/button';
import { Spotlight } from '../../shared/ui/guide';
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

export function GuideHelp({ onReplay }: { onReplay: () => void }) {
  const { t } = useTranslation();
  const { preferences, failed, update } = useGuidance();
  return (
    <section className="mb-panel flex flex-wrap items-center gap-field rounded-panel border border-border bg-card p-field">
      <div className="min-w-0 flex-[1_1_16rem]">
        <h3>{t(($) => $['core-guide-title'])}</h3>
        <p className="text-caption text-muted-foreground">{t(($) => $['core-guide-help'])}</p>
        {failed && <p role="alert">{t(($) => $['core-guide-error'])}</p>}
      </div>
      {preferences?.home !== 'skipped' && (
        <Button type="button" size="sm" variant="ghost" onClick={() => update({ action: 'skip' })}>
          {t(($) => $['core-guide-skip'])}
        </Button>
      )}
      <Button id="guide-replay" type="button" size="sm" variant="outline" onClick={onReplay}>
        {t(($) => $['core-guide-replay'])}
      </Button>
    </section>
  );
}
