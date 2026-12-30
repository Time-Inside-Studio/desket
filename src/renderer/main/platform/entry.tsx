import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import i18n from 'i18next';
import { SHOW_BETA_NOTICE } from '../../../shared/beta-notice';
import { GuideProvider } from './guidance';
import { App } from './main';
import { BRAND_INTRO_REPLAY_EVENT, BrandIntro, shouldShowBrandIntro } from './brand-intro';
import { Startup } from './startup';
import { CharacterEditor } from './character-editor';
import { packageCommand } from './api';
import { initAppI18n } from '../../shared/i18n';
import { TooltipProvider } from '../../shared/ui/tooltip';
import { Button } from '../../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/dialog';

function ConsoleWindow() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'pending' | 'ready' | 'failed'>('pending');
  const [visible, setVisible] = useState(false);
  const [showBrandIntro, setShowBrandIntro] = useState(() => shouldShowBrandIntro());
  const [showBetaNotice, setShowBetaNotice] = useState(false);
  const [announcement, setAnnouncement] = useState<{ id: string; revision: number; title: string; body: string } | null>(null);
  const reported = useRef(false);
  const ready = useCallback((next: 'ready' | 'failed') => {
    if (next === 'ready' && !reported.current) {
      reported.current = true;
      window.platform.startup?.('data-ready', performance.now());
    }
    setStatus(next);
  }, []);
  const reveal = useCallback(() => setVisible(true), []);
  const completeBrandIntro = useCallback(() => setShowBrandIntro(false), []);
  useEffect(() => {
    const onReplay = () => setShowBrandIntro(true);
    window.addEventListener(BRAND_INTRO_REPLAY_EVENT, onReplay);
    return () => window.removeEventListener(BRAND_INTRO_REPLAY_EVENT, onReplay);
  }, []);
  useEffect(() => {
    if (!SHOW_BETA_NOTICE) return;
    void window.platform.command('view', {}).then((result: any) => {
      const version = typeof result?.version === 'string' ? result.version : '';
      if (version && localStorage.getItem('desket.betaNoticeVersion') !== version) setShowBetaNotice(true);
    }).catch(() => setShowBetaNotice(true));
  }, []);
  const dismissBetaNotice = useCallback(() => {
    setShowBetaNotice(false);
    void window.platform.command('view', {}).then((result: any) => {
      if (typeof result?.version === 'string') {
        localStorage.setItem('desket.betaNoticeVersion', result.version);
        void window.platform.command('beta-notice-dismiss', { version: result.version });
      }
    }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!visible || showBrandIntro || showBetaNotice) return;
    void window.platform.command('app-update', { action: 'announcement-refresh' }).finally(() => {
      void window.platform.command('app-update', { action: 'announcements', proxies: navigator.language }).then((result: any) => {
        if (Array.isArray(result) && result[0]) setAnnouncement(result[0]);
      }).catch(() => {});
    });
  }, [visible, showBrandIntro, showBetaNotice]);
  useEffect(() => {
    window.__platformReady = visible && status === 'ready';
    if (visible && status === 'ready') window.platform.startup?.('interactive', performance.now());
  }, [visible, status]);
  return (
    <>
      {showBrandIntro ? (
        <BrandIntro settled={status !== 'pending'} onReveal={reveal} onComplete={completeBrandIntro} />
      ) : (
        !visible && <Startup settled={status !== 'pending'} onFinish={reveal} />
      )}
      <div inert={!visible} className="console-content">
        <App onStartup={ready} />
      </div>
      <Dialog open={showBetaNotice && visible && !showBrandIntro} onOpenChange={(open) => { if (!open) dismissBetaNotice(); }}>
        <DialogContent
          showCloseButton={false}
          footer={
            <DialogFooter>
              <Button onClick={dismissBetaNotice}>
                {t(($) => $['platform-extra-beta-notice-confirm'])}
              </Button>
            </DialogFooter>
          }
        >
          <DialogHeader>
            <DialogTitle>{t(($) => $['platform-extra-beta-notice-title'])}</DialogTitle>
            <DialogDescription className="whitespace-pre-line">
              {t(($) => $['platform-extra-beta-notice-description'])}
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
      <Dialog open={announcement !== null && visible && !showBrandIntro && !showBetaNotice} onOpenChange={(open) => {
        if (!open && announcement) {
          void window.platform.command('app-update', { action: 'announcement-ack', proxies: announcement });
          setAnnouncement(null);
        }
      }}>
        <DialogContent footer={<DialogFooter><Button onClick={() => {
          if (announcement) void window.platform.command('app-update', { action: 'announcement-ack', proxies: announcement });
          setAnnouncement(null);
        }}>我知道了</Button></DialogFooter>}>
          <DialogHeader><DialogTitle>{announcement?.title}</DialogTitle><DialogDescription className="whitespace-pre-line">{announcement?.body}</DialogDescription></DialogHeader>
        </DialogContent>
      </Dialog>
    </>
  );
}

void initAppI18n();
createRoot(document.getElementById('root')!).render(
  <I18nextProvider i18n={i18n}>
    <TooltipProvider delayDuration={250} skipDelayDuration={300}>
      <GuideProvider editor={location.hash === '#character-editor'}>
        {location.hash === '#character-editor' ? <CharacterEditor call={packageCommand} /> : <ConsoleWindow />}
      </GuideProvider>
    </TooltipProvider>
  </I18nextProvider>,
);
