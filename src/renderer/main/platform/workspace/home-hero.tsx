import React from 'react';
import { ArrowRight, Library, Loader2, MessageCircle, MessagesSquare, Shirt, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { roster as rosterSelectors, translateKnown } from '../../../shared/dynamic-selectors';
import { Toolbar } from '../../../shared/ui/page-layout';
import { Button } from '../../../shared/ui/button';
import { command } from '../api';
import { notify } from '../notifications';
import { Portrait } from '../portrait';
import { ThemeCard } from '../theme';

interface HomeHeroProps {
  firstRole: boolean;
  busy: boolean;
  canImport: boolean;
  canStart: boolean;
  canLaunch: boolean;
  recent?: { characterId: string; version: string; name: string };
  recentInstance?: { instanceId: string; visible?: boolean; surface?: string };
  hasHistory: boolean;
  pendingAction: string;
  requestImport: (paths?: string[], origin?: HTMLElement) => void;
  navigate: (page: string) => Promise<unknown>;
  launch: (characterId: string, version?: string, actionKey?: string) => Promise<unknown>;
  act: (action: () => Promise<unknown>, interrupt?: boolean, actionKey?: string) => Promise<unknown>;
}

export function HomeHero({
  firstRole,
  busy,
  canImport,
  canStart,
  canLaunch,
  recent,
  recentInstance,
  hasHistory,
  pendingAction,
  requestImport,
  navigate,
  launch,
  act,
}: HomeHeroProps) {
  const { t } = useTranslation();
  const inScene = recentInstance?.surface === 'scene';
  const next = inScene
    ? t(($) => $['core-home-open-scene'])
    : recentInstance?.visible
      ? t(($) => $['core-roster-locate'])
      : recentInstance
        ? t(($) => $['core-platform-show-role'])
        : !recent
          ? t(($) => $['core-home-browse'])
          : hasHistory
            ? t(($) => $['core-home-continue'])
            : t(($) => $['core-home-first-launch']);
  if (firstRole)
    return (
      <ThemeCard className="continue-card home-onboarding shadow-none">
        <div className="home-onboarding-copy">
          <div id="continue-avatar" aria-hidden="true">
            <span className="continue-symbol">
              <Library />
            </span>
          </div>
          <div className="continue-copy min-w-0 [overflow-wrap:anywhere]">
            <h2 id="continue-name">{t(($) => $['core-home-add-first'])}</h2>
            <p className="text-caption text-muted-foreground">{t(($) => $['core-home-local'])}</p>
          </div>
          <Toolbar className="continue-actions">
            <Button
              id="browse"
              disabled={busy}
              onClick={(event) => {
                if (canImport) requestImport(undefined, event.currentTarget);
                else void navigate('library').catch((error) => notify(error.message, true));
              }}
            >
              {canImport ? t(($) => $['core-home-choose-package']) : t(($) => $['core-home-browse'])}
              {canImport ? <Upload aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
            </Button>
          </Toolbar>
        </div>
      </ThemeCard>
    );
  return (
    <ThemeCard
      className="continue-card grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-[clamp(14px,2.5vw,24px)] shadow-none"
      data-running={recentInstance ? 'true' : undefined}
    >
      <div id="continue-avatar" aria-hidden="true">
        {recent ? (
          <Portrait item={recent} />
        ) : (
          <span className="continue-symbol">
            <Library />
          </span>
        )}
      </div>
      <div className="continue-copy min-w-0 [overflow-wrap:anywhere]">
        <h2 id="continue-name">
          {recent?.name || (hasHistory ? t(($) => $['core-home-last-unavailable']) : t(($) => $['core-home-start']))}
        </h2>
        {recentInstance && (
          <p className="text-caption text-muted-foreground">
            {inScene
              ? t(($) => $['core-roster-scene'])
              : recentInstance.visible === false
                ? t(($) => $['core-roster-hidden'])
                : t(($) => $['core-home-on-desktop'])}
          </p>
        )}
      </div>
      <Toolbar className="continue-actions justify-end">
        {recentInstance ? (
          <>
            {!inScene && recentInstance.visible !== false && (
              <Button
                data-guide-target="home-wardrobe"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  act(() => command('wardrobe', { instanceId: recentInstance.instanceId }), false, 'hero:wardrobe')
                }
              >
                {pendingAction === 'hero:wardrobe' ? <Loader2 className="animate-spin" /> : <Shirt size={15} />}
                {t(($) => $['core-guide-wardrobe-btn'])}
              </Button>
            )}
            <Button
              data-guide-target="home-chat"
              variant="secondary"
              disabled={busy}
              onClick={() => act(() => command('chat', { instanceId: recentInstance.instanceId }), false, 'hero:chat')}
            >
              {pendingAction === 'hero:chat' ? <Loader2 className="animate-spin" /> : <MessageCircle size={15} />}
              {translateKnown(t, rosterSelectors, 'chat', 'chat')}
            </Button>
            <Button
              data-guide-target="home-long-chat"
              variant="outline"
              disabled={busy}
              onClick={() =>
                act(() => command('chat-window', { instanceId: recentInstance.instanceId }), false, 'hero:long-chat')
              }
            >
              {pendingAction === 'hero:long-chat' ? <Loader2 className="animate-spin" /> : <MessagesSquare size={15} />}
              {t(($) => $['core-guide-long-chat-btn'])}
            </Button>
          </>
        ) : recent ? (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => navigate('library').catch((error) => notify(error.message, true))}
          >
            <Library size={15} />
            {t(($) => $['core-home-browse'])}
          </Button>
        ) : null}
        <Button
          id="browse"
          disabled={busy || (!!recent && !recentInstance && (!canStart || !canLaunch))}
          onClick={() => {
            if (recent) return launch(recent.characterId, recent.version, 'hero:launch');
            return navigate('library');
          }}
        >
          {pendingAction === 'hero:launch' && <Loader2 className="animate-spin" />}
          {next}
          {pendingAction !== 'hero:launch' && <ArrowRight size={16} />}
        </Button>
      </Toolbar>
    </ThemeCard>
  );
}
