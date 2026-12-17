import { ImageIcon } from 'lucide-react';
import { createWindowView } from '../shared/window-view';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '../shared/ui/select';
import { useSceneText } from '../shared/scene-text';

type Backdrop = { id: string; name: string; group: string };
export const sceneBackdrops = createWindowView({ entries: [] as Backdrop[], value: '', busy: false });

export function SceneBackdrops() {
  const text = useSceneText();
  const { entries, value, busy } = sceneBackdrops.useSnapshot();
  if (!entries.length) return null;
  const label = text(($) => $['scene-chat-background']);
  const selected = entries.find((backdrop) => backdrop.id === value);
  return (
    <Select
      value={value || 'follow'}
      disabled={busy}
      onValueChange={(next) => window.chooseSceneBackdrop?.(next === 'follow' ? '' : next)}
    >
      <SelectTrigger id="scene-backdrop" size="sm" className="scene-backdrop-trigger" aria-label={label}>
        <ImageIcon aria-hidden="true" />
        <SelectValue>{selected?.name || text(($) => $['scene-follow-character-location'])}</SelectValue>
      </SelectTrigger>
      <SelectContent className="scene-backdrop-menu">
        <SelectItem value="follow">{text(($) => $['scene-follow-character-location'])}</SelectItem>
        {[...Map.groupBy(entries, (backdrop) => backdrop.group)].map(([group, rows]) => (
          <SelectGroup key={group}>
            <SelectLabel>{group}</SelectLabel>
            {rows.map((row) => (
              <SelectItem key={row.id} value={row.id}>
                {row.name}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

declare global {
  interface Window {
    renderSceneBackdrops: typeof sceneBackdrops.publishSync;
    chooseSceneBackdrop?: (id: string) => void;
  }
}
