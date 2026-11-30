import { memo } from 'react';
import { Users } from 'lucide-react';
import { useGraphText, type GraphSelector } from '../shared/graph-text';
import { Badge } from '../shared/ui/badge';
import { Button } from '../shared/ui/button';
import { ScrollArea } from '../shared/ui/scroll-area';
import { cn } from '../shared/ui/utils';
import { createWindowView } from '../shared/window-view';

type Person = { id: string; name: string; image: string };
type Directory = { people: Person[]; empty?: GraphSelector; selected?: string; choose?: (id: string) => void };
type Highlight = { width: number; height: number; path: string; stroke: string };
type Tooltip = { title: string; label: string; category: string; lines: string[]; note?: string; edited?: boolean };

const directory = createWindowView<Directory>({ people: [] });
const highlight = createWindowView<Highlight | null>(null);
const tooltip = createWindowView<Tooltip | null>(null);

const PersonRow = memo(function PersonRow({
  item,
  active,
  choose,
}: {
  item: Person;
  active: boolean;
  choose?: (id: string) => void;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn(
        'person h-auto w-full justify-start gap-2.5 rounded-md border border-transparent px-2 py-1.5 text-left font-normal transition-colors [content-visibility:auto] [contain-intrinsic-size:auto_38px]',
        active
          ? 'border-primary/25 bg-(--selection) font-medium text-primary hover:bg-(--selection)'
          : 'text-foreground hover:bg-accent/70',
      )}
      type="button"
      data-person={item.id}
      aria-pressed={active}
      onClick={() => choose?.(item.id)}
    >
      <img
        src={item.image}
        alt=""
        className={cn(
          'size-7 shrink-0 rounded-full object-cover ring-1',
          active ? 'ring-primary/50' : 'ring-border',
        )}
      />
      <span className="min-w-0 flex-1 truncate text-xs">{item.name}</span>
    </Button>
  );
});

export const GraphDirectory = memo(function GraphDirectory() {
  const text = useGraphText();
  const data = directory.useSnapshot();
  return (
    <ScrollArea
      className="people min-h-0 flex-1"
      horizontal
      viewport={{
        role: 'region',
        'aria-label': text(($) => $['graph-people-directory']),
        className: 'overscroll-contain px-2.5 pb-2.5',
      }}
    >
      <div id="people" className="people-list flex flex-col gap-0.5">
        {data.people.map((item) => (
          <PersonRow key={item.id} item={item} active={data.selected === item.id} choose={data.choose} />
        ))}
        {data.empty ? (
          <div className="empty flex flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border bg-card/60 px-3 py-6 text-center text-xs text-muted-foreground">
            <Users className="size-4 text-muted-foreground/70" aria-hidden="true" />
            <p className="m-0">{text(data.empty)}</p>
          </div>
        ) : null}
      </div>
    </ScrollArea>
  );
});

export const GraphHighlight = memo(function GraphHighlight() {
  const data = highlight.useSnapshot();
  return (
    <svg
      id="relation-highlight"
      className="pointer-events-none absolute inset-0 z-[1] h-full w-full"
      aria-hidden="true"
      viewBox={data ? `0 0 ${data.width} ${data.height}` : undefined}
    >
      {data ? (
        <>
          <path d={data.path} fill="none" stroke="var(--card)" strokeWidth={7} strokeLinecap="round" />
          <path d={data.path} fill="none" stroke={data.stroke} strokeWidth={3.5} strokeLinecap="round" />
        </>
      ) : null}
    </svg>
  );
});

export const GraphTooltip = memo(function GraphTooltip() {
  const __graphText = useGraphText();
  const data = tooltip.useSnapshot();
  return (
    <div
      id="relation-tooltip"
      className="pointer-events-none absolute z-[5] max-h-[65%] max-w-[min(360px,90%)] overflow-hidden rounded-lg border border-border bg-popover px-3.5 py-3 text-popover-foreground shadow-(--shadow-popover)"
      role="tooltip"
      hidden={!data}
    >
      {data ? (
        <div className="relation-summary flex max-h-[320px] max-w-[360px] flex-col gap-1.5 overflow-hidden text-xs leading-relaxed [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-[13px] font-semibold text-foreground">{data.title}</strong>
            {data.edited ? (
              <Badge variant="default" className="text-[10px]">
                {__graphText(($) => $['graph-local-relationship-edit'])}
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary" className="text-[11px] font-medium">
              {data.label}
            </Badge>
            <small className="text-[11px] text-muted-foreground">{data.category}</small>
          </div>
          {data.lines.length > 0 ? (
            <div className="mt-0.5 flex flex-col gap-1 border-t border-border pt-1.5">
              {data.lines.map((line, index) => (
                <p key={index} className="m-0 text-[11px] leading-relaxed text-foreground">
                  {line}
                </p>
              ))}
            </div>
          ) : null}
          {data.note ? <p className="m-0 text-[11px] text-muted-foreground">{data.note}</p> : null}
        </div>
      ) : null}
    </div>
  );
});

export const graphDirectoryView = {
  directory: directory.publish,
  highlight: highlight.publish,
  tooltip: tooltip.publishSync,
  reset() {
    directory.publish({ people: [] });
    highlight.publish(null);
    tooltip.publish(null);
  },
};
