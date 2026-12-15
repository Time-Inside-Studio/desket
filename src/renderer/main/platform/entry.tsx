import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import { App } from './main';
import { Startup } from './startup';
import { CharacterEditor } from './character-editor';
import { call } from './packages';
import { initAppI18n } from '../../shared/i18n';

function ConsoleWindow() {
  const [status, setStatus] = useState<'pending' | 'ready' | 'failed'>('pending');
  const [visible, setVisible] = useState(false);
  const reveal = useCallback(() => setVisible(true), []);
  useEffect(() => {
    window.__platformReady = visible && status === 'ready';
  }, [visible, status]);
  return (
    <>
      {!visible && <Startup settled={status !== 'pending'} onFinish={reveal} />}
      <div inert={!visible} className="console-content">
        <App onStartup={setStatus} />
      </div>
    </>
  );
}

void initAppI18n();
createRoot(document.getElementById('root')!).render(
  <I18nextProvider i18n={i18n}>
    {location.hash === '#character-editor' ? <CharacterEditor call={call} /> : <ConsoleWindow />}
  </I18nextProvider>,
);
