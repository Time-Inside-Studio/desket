import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ChevronLeft, ChevronRight, Coffee, Milestone } from 'lucide-react';
import { Action, Button } from '../shared/ui/button';
import { Tabs, TabsList, TabsTrigger } from '../shared/ui/tabs';
import { IconTooltipButton, InfoTip, Tooltip, TooltipContent, TooltipTrigger } from '../shared/ui/tooltip';
import { cn } from '../shared/ui/utils';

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
  open: boolean;
  onSelect?: (key: string | null) => void;
};

export function StoryTimeline({ choices, selected, roleName, unavailable, open, onSelect }: StoryTimelineProps) {
  const { t } = useTranslation();
  const hasRelated = choices.some((item) => item.related);
  const [tab, setTab] = useState<'role' | 'all'>(() => (hasRelated ? 'role' : 'all'));
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; left: number; moved: boolean } | null>(null);
  const hasMounted = useRef(false);
  const [scrollEdge, setScrollEdge] = useState({ left: false, right: false });

  const effectiveTab = hasRelated ? tab : 'all';
  const visible = effectiveTab === 'all' ? choices : choices.filter((item) => item.related);
  const current = choices.find((item) => item.key === selected);
  const selectedIndex = selected ? visible.findIndex((item) => item.key === selected) : -1;
  const daily = t(($) => $['core-story-daily']);
  const timeline = t(($) => $['core-story-timeline']);

  const syncScrollEdge = useCallback(() => {
    const rail = track.current;
    if (!rail) return;
    const left = rail.scrollLeft > 4;
    const right = rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 4;
    setScrollEdge((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const rail = track.current;
    if (!rail) return;
    const active = rail.querySelector<HTMLElement>('[aria-current="step"]');
    const targetLeft = active ? Math.max(0, active.offsetLeft - (rail.clientWidth - active.offsetWidth) / 2) : 0;
    const smooth = hasMounted.current && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    rail.scrollTo({ left: targetLeft, behavior: smooth ? 'smooth' : 'instant' });
    hasMounted.current = true;
    syncScrollEdge();
  }, [effectiveTab, selected, visible.length, open, syncScrollEdge]);

  useEffect(() => {
    const rail = track.current;
    if (!rail) return;
    const observer = new ResizeObserver(syncScrollEdge);
    observer.observe(rail);
    syncScrollEdge();
    return () => observer.disconnect();
  }, [syncScrollEdge, visible.length, open]);

  function scroll(direction: number) {
    const rail = track.current;
    if (rail) {
      rail.scrollBy({
        left: direction * rail.clientWidth * 0.72,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      });
    }
  }

  return (
    <div
      id="story-timeline"
      data-open={open}
      aria-hidden={!open}
      inert={!open}
      className="story-timeline-shell shrink-0"
    >
      <div className="min-h-0 overflow-hidden">
        <section
          aria-label={timeline}
          className="flex flex-col gap-compact border-b border-border/80 bg-card/65 py-compact backdrop-blur-sm"
        >
          <div className="flex flex-wrap items-center gap-compact px-field">
            {hasRelated ? (
              <Tabs
                value={effectiveTab}
                onValueChange={(value) => setTab(value === 'all' ? 'all' : 'role')}
                className="min-w-0 gap-0"
              >
                <TabsList
                  aria-label={timeline}
                  className="h-8 min-w-0 items-stretch group-data-[orientation=horizontal]/tabs:h-8"
                >
                  <TabsTrigger
                    value="role"
                    className="h-full flex-none max-w-[12rem] px-row py-0 text-caption leading-none"
                  >
                    <span className="truncate">{t(($) => $['core-story-route'], { name: roleName })}</span>
                  </TabsTrigger>
                  <TabsTrigger
                    value="all"
                    className="h-full flex-none px-row py-0 text-caption leading-none"
                  >
                    {t(($) => $['core-chat-filter-all'])}
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            ) : (
              <span className="text-caption font-medium text-foreground">{timeline}</span>
            )}

            <InfoTip label={timeline} content={t(($) => $['core-story-help'])} side="bottom" />

            <div className="ml-auto flex items-center gap-tight">
              <Button
                type="button"
                size="xs"
                variant={selected ? 'ghost' : 'secondary'}
                className={cn(
                  'gap-tight rounded-full px-row transition-colors',
                  !selected && 'border border-primary/25 bg-primary/10 text-primary hover:bg-primary/15',
                )}
                aria-pressed={!selected}
                onClick={() => selected && onSelect?.(null)}
              >
                <Coffee className="size-3.5" aria-hidden="true" />
                <span>{daily}</span>
              </Button>
              <IconTooltipButton
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={!scrollEdge.left}
                tooltip={t(($) => $['core-story-earlier'])}
                ariaLabel={t(($) => $['core-story-earlier'])}
                onClick={() => scroll(-1)}
              >
                <ChevronLeft className="size-3.5" aria-hidden="true" />
              </IconTooltipButton>
              <IconTooltipButton
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={!scrollEdge.right}
                tooltip={t(($) => $['core-story-later'])}
                ariaLabel={t(($) => $['core-story-later'])}
                onClick={() => scroll(1)}
              >
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </IconTooltipButton>
            </div>
          </div>

          <div
            className="story-rail-wrap relative"
            data-fade-left={scrollEdge.left ? 'true' : undefined}
            data-fade-right={scrollEdge.right ? 'true' : undefined}
          >
            <div
              key={effectiveTab}
              ref={track}
              className="story-rail story-rail-enter"
              onScroll={syncScrollEdge}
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
              {visible.map((item, index) => {
                const isSelected = item.key === selected;
                const isPassed = selectedIndex >= 0 && index < selectedIndex;
                return (
                  <Tooltip key={item.key}>
                    <TooltipTrigger asChild>
                      <Action
                        type="button"
                        className="story-point"
                        aria-current={isSelected ? 'step' : undefined}
                        data-passed={isPassed ? 'true' : undefined}
                        onClick={() => !isSelected && onSelect?.(item.key)}
                      >
                        <span className="max-w-full truncate text-micro">{item.route}</span>
                        <span className="story-marker" aria-hidden="true" />
                        <span className="max-w-full truncate text-caption font-medium">{item.name}</span>
                      </Action>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="max-w-[260px]">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium text-foreground">{item.label}</span>
                        {item.highlight && <span className="text-muted-foreground">{item.highlight}</span>}
                      </div>
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          </div>

          <div
            key={unavailable ? 'unavailable' : current?.key ?? 'daily'}
            className="story-summary-enter flex min-w-0 flex-wrap items-center gap-x-control gap-y-tight px-field text-caption text-muted-foreground"
          >
            {unavailable ? (
              <span role="status" className="text-warning">
                {t(($) => $['core-story-unavailable'])}
              </span>
            ) : current ? (
              <>
                <span className="inline-flex min-w-0 items-center gap-tight font-medium text-foreground">
                  <Milestone className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate">{current.label}</span>
                </span>
                {current.highlight && (
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{current.highlight}</span>
                )}
                {effectiveTab === 'role' && !current.related && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="ml-auto h-6 gap-tight px-control text-caption text-primary"
                    onClick={() => setTab('all')}
                  >
                    <span>{t(($) => $['core-story-view-all'])}</span>
                    <ArrowRight className="size-3" aria-hidden="true" />
                  </Button>
                )}
              </>
            ) : (
              <>
                <span className="inline-flex shrink-0 items-center gap-tight font-medium text-foreground">
                  <Coffee className="size-3.5 text-primary" aria-hidden="true" />
                  <span>{daily}</span>
                </span>
                <span className="min-w-0 flex-1 truncate">{t(($) => $['core-story-daily-hint'])}</span>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
