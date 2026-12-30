import React from 'react';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '../../../shared/ui/card';
import { ThemeCard } from '../theme';
import type { LibraryItem, LaunchHistory } from './library-model';

interface HomeHistoryProps {
  history: LaunchHistory[];
  items: LibraryItem[];
  cards: (groups: LibraryItem[][], history: LaunchHistory) => React.ReactNode;
  navigate: (page: string) => Promise<unknown>;
}

export function HomeHistory({ history, items, cards, navigate }: HomeHistoryProps) {
  const { t } = useTranslation();
  if (!history.length) return null;
  return (
    <section
      className="platform-surface home-history min-w-0 rounded-panel border border-border bg-card p-inset text-card-foreground"
      aria-labelledby="home-history-title"
    >
      <div className="section-heading flex items-center justify-between gap-panel">
        <h2 id="home-history-title">{t(($) => $['core-home-recent'])}</h2>
        <Button size="sm" variant="ghost" id="all-characters" onClick={() => navigate('library')}>
          {t(($) => $['core-home-all-characters'])}
          <ArrowRight size={14} />
        </Button>
      </div>
      <div
        id="home-characters"
        className="character-grid grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-panel"
      >
        {history.slice(0, 6).map((entry) => {
          const rows = items.filter((item) => item.characterId === entry.characterId);
          return rows.length ? (
            cards([rows], entry)
          ) : (
            <ThemeCard key={entry.characterId} className="character-card character-card-unavailable shadow-none">
              <CardHeader className="gap-control">
                <CardTitle className="truncate text-reading text-muted-foreground">{entry.characterId}</CardTitle>
                <CardDescription className="text-caption">
                  {t(($) => $['platform-extra-history-unavailable'], { id: entry.characterId })}
                </CardDescription>
              </CardHeader>
              <CardContent className="mt-auto">
                <Button size="sm" variant="outline" onClick={() => navigate('library')}>
                  {t(($) => $['platform-extra-choose-version'])}
                </Button>
              </CardContent>
            </ThemeCard>
          );
        })}
      </div>
    </section>
  );
}
