import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import { App } from './main';
import { CharacterEditor } from './character-editor';
import { call } from './packages';
import { initAppI18n } from '../../shared/i18n';

void initAppI18n();
createRoot(document.getElementById('root')!).render(
  <I18nextProvider i18n={i18n}>
    {location.hash === '#character-editor' ? <CharacterEditor call={call} /> : <App />}
  </I18nextProvider>,
);
