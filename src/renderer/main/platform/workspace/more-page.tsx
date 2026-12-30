import { Blocks, ChevronRight, Network, Smartphone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import type { WorkspaceView } from './model';

export function MorePage({
  graph,
  navigate,
}: {
  graph?: WorkspaceView['ui']['items'][number];
  navigate: (page: string) => void;
}) {
  const { t } = useTranslation();
  const items = [
    {
      page: 'pocket',
      icon: Smartphone,
      label: t(($) => $['platform-extra-pocket-title']),
      detail: t(($) => $['core-more-pocket']),
    },
    ...(graph
      ? [{ page: 'graph', icon: Network, label: t(($) => $['core-nav-graph']), detail: t(($) => $['core-more-graph']) }]
      : []),
    { page: 'plugins', icon: Blocks, label: t(($) => $['core-nav-plugins']), detail: t(($) => $['core-more-plugins']) },
  ];
  return (
    <section
      id="page-more"
      className="page platform-enter mx-auto grid min-w-0 max-w-[920px] divide-y divide-border rounded-panel border border-border bg-card"
    >
      {items.map(({ page, icon: Icon, label, detail }) => (
        <Button
          key={page}
          data-page={page}
          data-return-focus={page}
          data-contribution-id={page === 'graph' ? graph?.id : undefined}
          variant="ghost"
          className="h-auto min-w-0 justify-start gap-panel py-inset text-start whitespace-normal has-[>svg]:px-inset"
          onClick={() => navigate(page)}
        >
          <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
          <span className="grid min-w-0 gap-tight [overflow-wrap:anywhere]">
            <span>{label}</span>
            <span className="text-caption font-normal text-muted-foreground">{detail}</span>
          </span>
          <ChevronRight className="ms-auto text-muted-foreground" aria-hidden="true" />
        </Button>
      ))}
    </section>
  );
}
