import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import { GuideProvider } from './guidance';
import { App } from './main';
import { BrandIntro, shouldShowBrandIntro } from './brand-intro';
import { Startup } from './startup';
import { CharacterEditor } from './character-editor';
import { packageCommand } from './api';
import { initAppI18n } from '../../shared/i18n';
import { TooltipProvider } from '../../shared/ui/tooltip';

function ConsoleWindow() {
  const [status, setStatus] = useState<'pending' | 'ready' | 'failed'>('pending');
  const [visible, setVisible] = useState(false);
  const [showBrandIntro, setShowBrandIntro] = useState(() => shouldShowBrandIntro());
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
