import { memo, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { Users } from 'lucide-react';
import { useGraphText } from '../shared/graph-text';
import { EmptyState } from '../shared/ui/page-layout';
import { Badge } from '../shared/ui/badge';
import { Button } from '../shared/ui/button';
import { ScrollArea } from '../shared/ui/scroll-area';
import { cn } from '../shared/ui/utils';
import { graphStore, type GraphPersonRow } from './graph-state';

const PersonRow = memo(function PersonRow({
  item,
  active,
  onSelect,
}: {
  item: GraphPersonRow;
  active: boolean;
  onSelect: (id: string) => void;
}) {
  const text = useGraphText();
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn(
        'person h-auto w-full justify-start gap-row rounded-control border border-transparent px-control py-compact text-left font-normal transition-colors [content-visibility:auto] [contain-intrinsic-size:auto_40px]',
        active
          ? 'border-primary/25 bg-selection font-medium text-primary hover:bg-selection'
          : 'text-foreground hover:bg-accent/70',
      )}
      type="button"
      data-person={item.id}
      aria-pressed={active}
      onClick={() => onSelect(item.id)}
    >
      <span className="relative shrink-0">
        <img
          src={item.image}
          alt=""
          className={cn(
            'size-7 rounded-full object-cover ring-1',
            active ? 'ring-primary/60' : item.installed ? 'ring-primary/40' : 'ring-border',
          )}
        />
        {item.installed ? (
          <span
            className="graph-node-installed absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-[1.5px] ring-card"
            title={text(($) => $['graph-role-installed'])}
            aria-hidden="true"
          />
        ) : null}
      </span>
      <span className="min-w-0 flex-1 truncate text-body">{item.name}</span>
      {item.relationCount > 0 ? (
        <span className={cn('shrink-0 text-micro tabular-nums', active ? 'text-primary/80' : 'text-muted-foreground')}>
          {item.relationCount}
        </span>
      ) : null}
    </Button>
  );
});

export const GraphDirectory = memo(function GraphDirectory({ onSelect }: { onSelect: (id: string) => void }) {
  const text = useGraphText();
  const data = graphStore.directory.useSnapshot();

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (data.people.length === 0) return;
    event.preventDefault();
    const currentIndex = data.people.findIndex((p) => p.id === data.selectedId);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const nextIndex =
      currentIndex < 0
        ? delta > 0
          ? 0
          : data.people.length - 1
        : (currentIndex + delta + data.people.length) % data.people.length;
    const next = data.people[nextIndex];
    if (next) {
      onSelect(next.id);
      const button = event.currentTarget.querySelector<HTMLButtonElement>(`[data-person="${CSS.escape(next.id)}"]`);
      button?.focus();
    }
  };

  return (
    <ScrollArea
      className="people min-h-0 flex-1"
      viewport={{
        role: 'region',
        'aria-label': text(($) => $['graph-people-directory']),
        className: 'overscroll-contain px-control pb-control',
      }}
    >
      <div id="people" className="people-list flex flex-col gap-0.5" onKeyDown={handleKeyDown}>
        {data.people.map((item) => (
          <PersonRow key={item.id} item={item} active={data.selectedId === item.id} onSelect={onSelect} />
        ))}
        {data.empty ? (
          <EmptyState className="empty justify-center border-dashed bg-card/60 px-field text-caption">
            <Users className="size-4 text-muted-foreground/70" aria-hidden="true" />
            <p className="m-0">{text(data.empty)}</p>
          </EmptyState>
        ) : null}
      </div>
    </ScrollArea>
  );
});

export const GraphHighlight = memo(function GraphHighlight() {
  const data = graphStore.highlight.useSnapshot();
  return (
    <svg
      id="relation-highlight"
      className="pointer-events-none absolute inset-0 z-[2] h-full w-full"
      aria-hidden="true"
      preserveAspectRatio="none"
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
  const text = useGraphText();
  const data = graphStore.tooltip.useSnapshot();
  const boxRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || !data) return;
    const width = box.offsetWidth || 280;
    const height = box.offsetHeight || 120;
    const pad = 10;
    const offset = 14;
    let x = data.pointerX + offset;
    if (x + width + pad > data.stageWidth) x = data.pointerX - width - offset;
    x = Math.max(pad, Math.min(data.stageWidth - width - pad, x));

    let y = data.pointerY + offset;
    if (y + height + pad > data.stageHeight) y = data.pointerY - height - offset;
    y = Math.max(pad, Math.min(data.stageHeight - height - pad, y));

    box.style.left = `${x}px`;
    box.style.top = `${y}px`;
  }, [data]);

  if (!data) return null;

  return (
    <div
      ref={boxRef}
      id="relation-tooltip"
      className="pointer-events-none absolute z-[15] max-h-[65%] max-w-[min(340px,90%)] overflow-hidden rounded-panel border border-border bg-popover px-3.5 py-field text-popover-foreground shadow-floating"
      role="tooltip"
    >
      <div className="relation-summary flex max-h-[300px] flex-col gap-compact overflow-hidden text-caption leading-relaxed [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center justify-between gap-control">
          <strong className="text-body font-semibold text-foreground">{data.title}</strong>
          {data.edited ? (
            <Badge variant="default" className="text-detail">
              {text(($) => $['graph-local-relationship-edit'])}
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-compact">
          <Badge variant="secondary" className="gap-compact text-micro font-medium">
            <span className={cn(`graph-cat-${data.primaryCategory}`, 'size-1.5 rounded-full')} aria-hidden="true" />
            {data.label}
          </Badge>
          <small className="text-micro text-muted-foreground">{data.category}</small>
        </div>
        {data.lines.length > 0 ? (
          <div className="mt-0.5 flex flex-col gap-tight border-t border-border pt-compact">
            {data.lines.map((line, index) => (
              <p key={index} className="m-0 text-micro leading-relaxed text-foreground">
                {line}
              </p>
            ))}
          </div>
        ) : null}
        {data.note ? <p className="m-0 text-micro text-muted-foreground">{data.note}</p> : null}
      </div>
    </div>
  );
});
