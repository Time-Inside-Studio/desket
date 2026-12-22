import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronRight, Compass, MessageCircle, Monitor } from 'lucide-react';
import { Button } from '../../../shared/ui/button';
import { GuideSteps } from '../../../shared/ui/guide';
import { cn } from '../../../shared/ui/utils';
import { type GuideGoal } from '../../../../shared/contracts/operation-guide';
import { command } from '../api';
import { useGuidance } from '../guidance';
import { homeStep, type GuideInstance } from './guide-plan';

interface Props {
  goal: GuideGoal;
  hasCharacter: boolean;
  name?: string;
  instance?: GuideInstance;
  choosePackage?: (origin: HTMLElement) => void;
  busy: boolean;
  canStart: boolean;
  navigate: (page: string, target?: { section: string }) => void;
}

export function HomeGuide({ goal, hasCharacter, name, instance, canStart, navigate, choosePackage, busy }: Props) {
  const { t } = useTranslation();
  const { update, failed } = useGuidance();
  const [chat, setChat] = useState<'loading' | 'ready' | 'setup' | 'failed' | 'disabled'>('loading');
  const [retry, setRetry] = useState(0);
  const instanceId = instance?.instanceId;
  useEffect(() => {
    let active = true;
    setChat('loading');
    if (goal === 'chat' && instanceId) {
      void command('guide-chat-status')
        .then((result) => {
          if (active) setChat(result.available === false ? 'disabled' : result.configured ? 'ready' : 'setup');
        })
        .catch(() => {
          if (active) setChat('failed');
        });
    }
    return () => {
      active = false;
    };
  }, [goal, instanceId, retry]);
  const stage = homeStep(goal, hasCharacter, instance, chat === 'ready');
  const options = [
    { id: 'desktop', icon: Monitor, label: t(($) => $['core-guide-desktop']) },
    { id: 'chat', icon: MessageCircle, label: t(($) => $['core-guide-chat']) },
    { id: 'explore', icon: Compass, label: t(($) => $['core-guide-explore']) },
  ] as const;
  const steps = [
    t(($) => $['core-guide-install']),
    t(($) => $['core-guide-launch']),
    ...(goal === 'chat'
      ? [t(($) => $['core-guide-setup']), t(($) => $['core-guide-talk'])]
      : [t(($) => $['core-guide-interact'])]),
  ];
  const current = {
    install: 0,
    launch: 1,
    restore: 1,
    scene: 1,
    interact: 2,
    restricted: 2,
    setup: 2,
    talk: 3,
    explore: 0,
  }[stage];
  const message = {
    install: t(goal === 'chat' ? ($) => $['core-guide-chatIntro'] : ($) => $['core-guide-intro']),
    launch: t(canStart ? ($) => $['core-guide-launchHint'] : ($) => $['core-guide-paused']),
    restore: t(($) => $['core-guide-hidden']),
    scene: t(($) => $['core-guide-scene']),
    restricted: t(($) => $['core-guide-restricted'], { name }),
    interact: t(($) => $['core-guide-interactHint'], { name }),
    setup:
      chat === 'failed'
        ? t(($) => $['core-guide-unknown'])
        : chat === 'loading'
          ? t(($) => $['core-guide-checking'])
          : chat === 'disabled'
            ? t(($) => $['core-guide-chatDisabled'])
            : t(($) => $['core-guide-setupHint']),
    talk: t(($) => $['core-guide-talkHint'], { name }),
    explore: t(($) => $['core-guide-exploreIntro']),
  }[stage];
  const close = (action: 'skip' | 'finish') => {
    document.getElementById('page-title')?.focus({ preventScroll: true });
    update({ action });
  };
  return (
    <section
      data-guide="home"
      aria-labelledby="guide-title"
      className="grid min-w-0 gap-panel rounded-panel border border-border bg-card p-panel [overflow-wrap:anywhere]"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          close('skip');
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-control">
        <h2 id="guide-title" className="text-base font-semibold">
          {t(($) => $['core-guide-goal'])}
        </h2>
        <Button variant="ghost" size="compact" className="text-muted-foreground" onClick={() => close('skip')}>
          {t(($) => $['core-guide-skip'])}
        </Button>
      </div>
      <div role="group" aria-labelledby="guide-title" className="grid min-w-0 gap-control @lg:grid-cols-3">
        {options.map(({ id, icon: Icon, label }) => (
          <Button
            key={id}
            variant="outline"
            aria-pressed={goal === id}
            data-guide-goal={id}
            className={cn(
              'h-auto min-h-10 min-w-0 justify-start text-start whitespace-normal shadow-none',
              goal === id && 'border-primary bg-primary/5 text-primary',
            )}
            onClick={() => update({ action: 'choose', goal: id })}
          >
            <Icon aria-hidden="true" />
            {label}
            {goal === id && <Check className="ms-auto" aria-hidden="true" />}
          </Button>
        ))}
      </div>
      {goal !== 'explore' && <GuideSteps steps={steps} current={current} />}
      <div className="flex min-w-0 flex-col gap-field @2xl:flex-row @2xl:items-center">
        <p className="min-w-0 @2xl:flex-1 text-body leading-relaxed text-muted-foreground" role="status">
          {message}
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-control">
          {stage === 'install' && (
            <Button variant="outline" onClick={() => navigate('packages', { section: 'get' })}>
              {t(($) => $['core-guide-get'])}
            </Button>
          )}
          {stage === 'install' && choosePackage && (
            <Button id="browse" disabled={busy} onClick={(event) => choosePackage(event.currentTarget)}>
              {t(($) => $['core-home-choose-package'])}
            </Button>
          )}
          {stage === 'setup' && chat === 'disabled' && (
            <Button size="sm" onClick={() => navigate('plugins')}>
              {t(($) => $['core-nav-plugins'])}
            </Button>
          )}
          {stage === 'setup' && ['setup', 'failed'].includes(chat) && (
            <Button id="guide-setup" size="sm" onClick={() => navigate('settings', { section: 'chat-setup' })}>
              {t(($) => $['core-guide-setup'])}
              <ChevronRight />
            </Button>
          )}
          {['restricted', 'interact'].includes(stage) && (
            <Button variant="outline" size="sm" onClick={() => navigate('shortcuts')}>
              {t(($) => $['core-guide-shortcuts'])}
            </Button>
          )}
          {stage === 'explore' && (
            <>
              <Button variant="outline" size="sm" onClick={() => navigate('packages', { section: 'author' })}>
                {t(($) => $['core-nav-packages'])}
              </Button>
              <Button variant="outline" size="sm" onClick={() => navigate('pocket')}>
                {t(($) => $['platform-extra-pocket-title'])}
              </Button>
              <Button variant="outline" size="sm" onClick={() => navigate('plugins')}>
                {t(($) => $['core-nav-plugins'])}
              </Button>
            </>
          )}
          {['talk', 'interact', 'explore'].includes(stage) && (
            <Button size="sm" variant="secondary" onClick={() => close('finish')}>
              {t(($) => $['core-guide-finish'])}
            </Button>
          )}
        </div>
      </div>
      {stage === 'setup' && chat === 'failed' && (
        <Button size="compact" variant="outline" onClick={() => setRetry(retry + 1)}>
          {t(($) => $['core-common-retry'])}
        </Button>
      )}
      {failed && <p role="alert">{t(($) => $['core-guide-error'])}</p>}
    </section>
  );
}
