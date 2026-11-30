import { createWindowView } from '../shared/window-view';
import { NativeSelect as Select } from '../shared/ui/native-select';
import { useSceneText } from '../shared/scene-text';

type Backdrop = { id: string; name: string; group: string };
export const sceneBackdrops = createWindowView<Backdrop[] | null>(null);

export function SceneBackdrops() {
  const text = useSceneText();
  const backdrops = sceneBackdrops.useSnapshot();
  const groups = Map.groupBy(backdrops ?? [], (backdrop) => backdrop.group);
  return (
    <Select id="scene-backdrop" className="ml-1 max-w-[min(55vw,230px)] bg-card text-foreground [font:inherit]">
      {backdrops && <option value="">{text(($) => $['scene-follow-character-location'])}</option>}
      {[...groups].map(([group, rows]) => (
        <optgroup key={group} label={group}>
          {rows.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}

declare global {
  interface Window {
    renderSceneBackdrops: typeof sceneBackdrops.publishSync;
  }
}
