import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, Coffee } from 'lucide-react';
import { Action, Button } from '../shared/ui/button';
import { IconTooltipButton } from '../shared/ui/tooltip';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../shared/ui/tabs';

export type StoryChoice = {
  key: string;
  label: string;
  route: string;
  name: string;
  related: boolean;
  highlight?: string;
};

type StoryTimelineProps = {
  key?: string;
  choices: StoryChoice[];
  selected?: string;
  roleName: string;
  unavailable: boolean;
  onSelect?: (key: string | null) => void;
};

export function StoryTimeline({ choices, selected, roleName, unavailable, onSelect }: StoryTimelineProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState('role');
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; left: number; moved: boolean } | null>(null);
  const visible = tab === 'all' ? choices : choices.filter((item) => item.related);
  const current = choices.find((item) => item.key === selected);
  const daily = t(($) => $['core-story-daily']);
  const timeline = t(($) => $['core-story-timeline']);

  useLayoutEffect(() => {
    const rail = track.current;
    if (!rail) return;
    const active = rail.querySelector<HTMLElement>('[aria-current="step"]');
    rail.scrollLeft = active ? active.offsetLeft - (rail.clientWidth - active.offsetWidth) / 2 : 0;
  }, [tab, selected, visible.length]);

  function scroll(direction: number) {
    const rail = track.current;
    if (rail)
      rail.scrollBy({
        left: direction * rail.clientWidth * 0.75,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      });
  }

  return (
    <Tabs
      id="story-timeline"
      value={tab}
      onValueChange={setTab}
      className="shrink-0 gap-tight border-b border-border bg-card/60 py-compact"
    >
      <div className="flex items-center gap-compact px-field">
        <TabsList aria-label={timeline} className="min-w-0 group-data-[orientation=horizontal]/tabs:h-action">
          <TabsTrigger value="role" className="min-w-0 text-caption">
            <span className="truncate">{t(($) => $['core-story-route'], { name: roleName })}</span>
          </TabsTrigger>
          <TabsTrigger value="all" className="text-caption">
            {t(($) => $['core-chat-filter-all'])}
          </TabsTrigger>
        </TabsList>
        <Button
          type="button"
          size="xs"
          variant={selected ? 'ghost' : 'secondary'}
          className="ml-auto"
          aria-pressed={!selected}
          onClick={() => selected && onSelect?.(null)}
        >
          <Coffee />
          {daily}
        </Button>
        <IconTooltipButton
          type="button"
          size="icon-xs"
          variant="ghost"
          tooltip={t(($) => $['core-story-earlier'])}
          ariaLabel={t(($) => $['core-story-earlier'])}
          onClick={() => scroll(-1)}
        >
          <ChevronLeft />
        </IconTooltipButton>
        <IconTooltipButton
          type="button"
          size="icon-xs"
          variant="ghost"
          tooltip={t(($) => $['core-story-later'])}
          ariaLabel={t(($) => $['core-story-later'])}
          onClick={() => scroll(1)}
        >
          <ChevronRight />
        </IconTooltipButton>
      </div>
      <TabsContent key={tab} value={tab}>
        {unavailable && (
          <div role="status" className="px-panel text-caption text-muted-foreground">
            {t(($) => $['core-story-unavailable'])}
          </div>
        )}
        <div
          ref={track}
          className="story-rail"
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            drag.current = {
              id: event.pointerId,
              x: event.clientX,
              left: event.currentTarget.scrollLeft,
              moved: false,
            };
          }}
          onPointerMove={(event) => {
            const start = drag.current;
            if (!start || start.id !== event.pointerId || !event.buttons) return;
            const delta = event.clientX - start.x;
            if (!start.moved && Math.abs(delta) < 5) return;
            start.moved = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            event.currentTarget.scrollLeft = start.left - delta;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onClickCapture={(event) => {
            if (drag.current?.moved && event.detail) event.stopPropagation();
            drag.current = null;
          }}
          onWheel={(event) => {
            if (!event.ctrlKey && !event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
              event.currentTarget.scrollLeft += event.deltaY;
            }
          }}
        >
          {visible.map((item) => (
            <Action
              key={item.key}
              type="button"
              className="story-point"
              aria-current={item.key === selected ? 'step' : undefined}
              title={[item.label, item.highlight].filter(Boolean).join('\n')}
              onClick={() => item.key !== selected && onSelect?.(item.key)}
            >
              <span className="max-w-full truncate text-micro">{item.route}</span>
              <span className="story-marker" />
              <span className="max-w-full truncate text-caption font-medium">{item.name}</span>
            </Action>
          ))}
        </div>
        {tab === 'role' && current && !current.related && (
          <Action className="mx-panel text-caption text-primary" type="button" onClick={() => setTab('all')}>
            {current.label} →
          </Action>
        )}
      </TabsContent>
    </Tabs>
  );
}
