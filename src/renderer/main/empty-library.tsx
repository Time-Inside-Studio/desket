import { CharacterLibrary } from './character-library';
import { mountWindow } from '../shared/mount-window';
import { Card } from '../shared/ui/card';
import { useTranslation } from 'react-i18next';

function EmptyLibrary() {
  const { t } = useTranslation();
  return (
    <>
      <main className="mx-auto grid min-h-dvh max-w-[900px] content-start gap-(--panel-gap) px-6 py-8 sm:px-9 sm:py-9">
        <header>
          <small className="tracking-[2px] text-primary">{'DESKTOP COMPANION / LIBRARY'}</small>
          <h1 className="my-[14px] text-[32px] leading-[1.4] max-[650px]:text-[26px]">
            {t(($) => $['core-empty-library-title'])}
          </h1>
          <p className="text-muted-foreground">{t(($) => $['core-empty-library-description'])}</p>
        </header>
        <Card
          id={'character-package-options'}
          className="resource-card gap-(--control-gap) p-(--panel-padding) shadow-[0_15px_36px_rgb(20_22_30_/_12%)] bg-card border border-border border-t-[4px] border-t-primary"
        >
          <h2 className="mt-0 text-[21px] text-primary">{t(($) => $['core-empty-library-heading'])}</h2>
          <CharacterLibrary />
        </Card>
        <footer className="text-[12px] text-muted-foreground">{t(($) => $['core-empty-library-footer'])}</footer>
      </main>
    </>
  );
}

mountWindow(<EmptyLibrary />);
