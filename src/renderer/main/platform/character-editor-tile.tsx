import type { DragEventHandler } from 'react';
import { Eye, EyeOff, Lock, Plus, RefreshCw } from 'lucide-react';
import { Action } from '../../shared/ui/button';
import { IconTooltipButton } from '../../shared/ui/tooltip';
import type { EditorLabels } from './character-editor-translation';

type TileProps = {
  key?: string;
  labels: EditorLabels;
  title: string;
  role: string;
  hint: string;
  thumbnail?: string;
  hidden?: boolean;
  selected: boolean;
  disabled: boolean;
  busy: boolean;
  wearable?: { worn: boolean; compatible: boolean; hint: string; toggle: () => void };
  onDrop: DragEventHandler<HTMLLIElement>;
  onSelect: () => void;
  onReplace?: () => void;
};

export function EditorLayerTile({
  labels,
  title,
  role,
  hint,
  thumbnail,
  hidden,
  selected,
  disabled,
  busy,
  wearable,
  onDrop,
  onSelect,
  onReplace,
}: TileProps) {
  return (
    <li
      className="character-editor-slot group/tile relative min-w-0 rounded-control border border-border transition-colors hover:border-guide data-[selected=true]:bg-surface-subtle data-[selected=true]:text-guide data-[selected=true]:outline-2 data-[selected=true]:-outline-offset-1 data-[selected=true]:outline-guide"
      data-selected={selected}
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
    >
      <Action
        className="character-editor-tile grid w-full gap-tight p-tight text-center text-caption disabled:opacity-55"
        disabled={busy || disabled}
        aria-pressed={selected}
        title={hint}
        onClick={onSelect}
      >
        <span className="character-editor-thumbnail grid h-[60px] min-w-0 place-items-center rounded-sm">
          {hidden ? (
            <Lock size={16} />
          ) : thumbnail ? (
            <img className="block h-[48px] w-[90%] object-contain" src={thumbnail} alt="" draggable={false} />
          ) : onReplace ? (
            '…'
          ) : (
            <Plus size={18} />
          )}
        </span>
        <span className="truncate">{title}</span>
        {role && <span className="truncate text-muted-foreground">{role}</span>}
      </Action>
      {wearable && (
        <IconTooltipButton
          size="icon-xs"
          variant="outline"
          className="character-editor-wear absolute top-tight left-tight aria-pressed:text-guide"
          disabled={busy || !wearable.compatible || hidden}
          aria-pressed={wearable.worn}
          ariaLabel={title}
          tooltip={wearable.hint}
          onClick={wearable.toggle}
        >
          {wearable.worn ? <Eye /> : <EyeOff />}
        </IconTooltipButton>
      )}
      {onReplace && (
        <IconTooltipButton
          className="character-editor-replace absolute top-tight right-tight opacity-0 group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 group-data-[selected=true]/tile:opacity-100"
          size="icon-xs"
          variant="outline"
          disabled={busy}
          onClick={onReplace}
          tooltip={labels.replace}
          ariaLabel={`${labels.replace} / ${title}`}
        >
          <RefreshCw />
        </IconTooltipButton>
      )}
    </li>
  );
}
