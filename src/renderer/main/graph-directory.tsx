import { useGraphText, type GraphSelector } from '../shared/graph-text';
import { createWindowView } from '../shared/window-view';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';

type Person = { id: string; name: string; image: string };
type Directory = { people: Person[]; empty?: GraphSelector; selected?: string; choose?: (id: string) => void };
type Highlight = { width: number; height: number; path: string; stroke: string };
type Tooltip = { title: string; label: string; category: string; lines: string[]; note?: string; edited?: boolean };
const directory = createWindowView<Directory>({ people: [] });
const highlight = createWindowView<Highlight | null>(null);
const tooltip = createWindowView<Tooltip | null>(null);

export function GraphDirectory() {
  const text = useGraphText();
  const data = directory.useSnapshot();
  return (
    <ScrollArea
      className="people min-h-0 flex-1"
      horizontal
      viewport={{
        role: 'region',
        'aria-label': text(($) => $['graph-people-directory']),
        className: 'overscroll-contain',
      }}
    >
      <div id="people" className="people-list">
        {data.people.map((item) => (
          <Button
            key={item.id}
            variant="ghost"
            className="person my-[2px] flex w-full items-center justify-center gap-[9px] border-transparent bg-transparent p-[7px] text-left"
            type="button"
            data-person={item.id}
            aria-pressed={data.selected === item.id}
            onClick={() => data.choose(item.id)}
          >
            <img src={item.image} alt="" />
            <span>{item.name}</span>
          </Button>
        ))}
        {data.empty && <p className="empty text-[12px] text-muted-foreground">{text(data.empty)}</p>}
      </div>
    </ScrollArea>
  );
}

export function GraphHighlight() {
  const data = highlight.useSnapshot();
  return (
    <svg
      id="relation-highlight"
      className="pointer-events-none absolute inset-0 z-[1] h-full w-full"
      aria-hidden="true"
      viewBox={data ? `0 0 ${data.width} ${data.height}` : undefined}
    >
      {data && (
        <>
          <path d={data.path} fill="none" stroke="var(--card)" strokeWidth={7} strokeLinecap="round" />
          <path d={data.path} fill="none" stroke={data.stroke} strokeWidth={3.5} strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function GraphTooltip() {
  const __graphText = useGraphText();
  const data = tooltip.useSnapshot();
  return (
    <div
      id="relation-tooltip"
      className="pointer-events-none absolute z-[5] max-h-[65%] max-w-[min(360px,90%)] overflow-hidden rounded-[9px] border border-border bg-card px-4 py-[14px] text-foreground shadow-[0_5px_24px_rgb(20_22_30_/_12%)]"
      role="tooltip"
      hidden={!data}
    >
      {data && (
        <div className="relation-summary max-h-[320px] max-w-[380px] overflow-hidden text-[12px] leading-[1.7] [overflow-wrap:anywhere]">
          <strong>{data.title}</strong>
          <p>{data.label}</p>
          <small>{data.category}</small>
          {data.lines.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
          {data.note && <p>{data.note}</p>}
          {data.edited && <small>{__graphText(($) => $['graph-local-relationship-edit'])}</small>}
        </div>
      )}
    </div>
  );
}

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
