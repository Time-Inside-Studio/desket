import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, MessagesSquare, Shirt, SlidersHorizontal } from 'lucide-react';
import { Button } from '../../../shared/ui/button';
import { Spotlight } from '../../../shared/ui/guide';
import { MultilineCopy } from '../../../shared/ui/tooltip';
import { type GuideGoal } from '../../../../shared/contracts/operation-guide';
import { command } from '../api';
import { useGuidance } from '../guidance';
import { homeStep, type GuideInstance } from './guide-plan';

interface Props {
  goal: GuideGoal;
  hasCharacter: boolean;
  name?: string;
  instance?: GuideInstance;
  canStart: boolean;
  navigate: (page: string, target?: { section: string }) => void;
}

export function HomeGuide({ goal, hasCharacter, name, instance, canStart, navigate }: Props) {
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
    { id: 'desktop', label: t(($) => $['core-guide-desktop']) },
    { id: 'chat', label: t(($) => $['core-guide-chat']) },
    { id: 'explore', label: t(($) => $['core-guide-explore']) },
  ] as const;
  const title = {
    install: t(($) => $['core-guide-install']),
    launch: t(($) => $['core-guide-launch']),
    restore: t(($) => $['core-platform-show-role']),
    scene: t(($) => $['core-home-open-scene']),
    restricted: t(($) => $['core-guide-desktop']),
    interact: t(($) => $['core-guide-interact']),
    setup: t(($) => $['core-guide-setup']),
    talk: t(($) => $['core-guide-talk']),
    explore: t(($) => $['core-guide-explore']),
  }[stage];
  const target =
    stage === 'explore' || (stage === 'setup' && chat === 'disabled')
      ? '[data-page=more]'
      : stage === 'setup'
        ? '[data-page=settings]'
        : stage === 'talk'
          ? '[data-guide-target=home-chat]'
          : '#page-home #browse';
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
  return (
    <Spotlight id="home" target={target} title={title} onDismiss={() => update({ action: 'finish' })}>
      <MultilineCopy text={message} />
      <div className="flex min-w-0 flex-wrap items-center gap-control empty:hidden">
        {stage === 'install' && (
          <Button size="sm" variant="outline" onClick={() => navigate('packages')}>
            {t(($) => $['core-guide-get'])}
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
        {['interact', 'talk'].includes(stage) && instanceId && (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void command('wardrobe', { instanceId })}
            >
              <Shirt className="size-3.5" aria-hidden="true" />
              {t(($) => $['core-guide-wardrobe-btn'])}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void command('chat-window', { instanceId })}
            >
              <MessagesSquare className="size-3.5" aria-hidden="true" />
              {t(($) => $['core-guide-long-chat-btn'])}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('settings', { section: 'desktop' })}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              {t(($) => $['core-guide-quick-menu-btn'])}
            </Button>
          </>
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
          <Button size="sm" variant="secondary" onClick={() => update({ action: 'finish' })}>
            {t(($) => $['core-guide-finish'])}
          </Button>
        )}
      </div>
      {stage === 'setup' && chat === 'failed' && (
        <Button size="compact" variant="outline" onClick={() => setRetry(retry + 1)}>
          {t(($) => $['core-common-retry'])}
        </Button>
      )}
      {failed && <p role="alert">{t(($) => $['core-guide-error'])}</p>}
      <div
        role="group"
        aria-label={t(($) => $['core-guide-goal'])}
        className="flex flex-wrap items-center gap-x-control gap-y-tight border-t border-border pt-control"
      >
        {options
          .filter((option) => option.id !== goal)
          .map(({ id, label }) => (
            <Button
              key={id}
              type="button"
              variant="link"
              size="compact"
              className="px-0"
              data-guide-goal={id}
              onClick={() => update({ action: 'choose', goal: id })}
            >
              {label}
            </Button>
          ))}
        <Button
          variant="ghost"
          size="compact"
          className="ms-auto"
          data-guide-skip
          onClick={() => update({ action: 'skip' })}
        >
          {t(($) => $['core-guide-skip'])}
        </Button>
      </div>
    </Spotlight>
  );
}
