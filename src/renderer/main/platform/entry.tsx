import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import { App } from './main';
import { Startup } from './startup';
import { CharacterEditor } from './character-editor';
import { packageCommand } from './api';
import { initAppI18n } from '../../shared/i18n';

function ConsoleWindow() {
  const [status, setStatus] = useState<'pending' | 'ready' | 'failed'>('pending');
  const [visible, setVisible] = useState(false);
  const reported = useRef(false);
  const ready = useCallback((next: 'ready' | 'failed') => {
    if (next === 'ready' && !reported.current) {
      reported.current = true;
      window.platform.startup?.('data-ready', performance.now());
    }
    setStatus(next);
  }, []);
  const reveal = useCallback(() => setVisible(true), []);
  useEffect(() => {
    window.__platformReady = visible && status === 'ready';
    if (visible && status === 'ready') window.platform.startup?.('interactive', performance.now());
  }, [visible, status]);
  return (
    <>
      {!visible && <Startup settled={status !== 'pending'} onFinish={reveal} />}
      <div inert={!visible} className="console-content">
        <App onStartup={ready} />
      </div>
    </>
  );
}

void initAppI18n();
createRoot(document.getElementById('root')!).render(
  <I18nextProvider i18n={i18n}>
    {location.hash === '#character-editor' ? <CharacterEditor call={packageCommand} /> : <ConsoleWindow />}
  </I18nextProvider>,
);
