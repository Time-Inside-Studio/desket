import { useSceneText } from '../shared/scene-text';
import { ScrollArea } from '../shared/ui/scroll-area';
import { createWindowView } from '../shared/window-view';
import { Button } from '../shared/ui/button';
import { Toolbar } from '../shared/ui/page-layout';
import { NativeSelect as Select } from '../shared/ui/native-select';
import { localizedCatalogLabel } from '../shared/catalog-display.mts';
import { useTranslation } from 'react-i18next';

type Role = {
  characterId: string;
  name: string;
  version: string;
  localizedNames?: Record<string, string>;
  seat?: { near?: boolean };
  placeholder?: boolean;
};
type Stance = { id: string; label: string; disabled: boolean; change: () => void };
type HistoryLine = { id?: string; name: string; text: string; kind?: string; speaker?: string };
type Scenery = { tea?: string; food?: string };
const teaLocations = [
  [532, 690],
  [820, 674],
  [992, 662],
  [1262, 633],
  [1537, 625],
];
const teaCenter = [0, 1].map((axis) => {
  const values = teaLocations.map((point) => point[axis]);
  return (Math.min(...values) + Math.max(...values)) / 2;
});
const stage = createWindowView<{ roles: Role[]; scenery: Scenery; fill: boolean }>({
  roles: [],
  scenery: {},
  fill: false,
});
const stances = createWindowView<Stance[]>([]);
const history = createWindowView<HistoryLine[]>([]);

export const scenarioStageView = {
  stage: stage.publishSync,
  stances: stances.publish,
  history: history.publish,
};

export function ScenarioCameraFill() {
  return (
    stage.useSnapshot().fill && (
      <img
        className="camera-fill pointer-events-none absolute inset-0 h-full w-full object-cover"
        alt=""
        draggable={false}
      />
    )
  );
}

export function ScenarioProps() {
  const { scenery } = stage.useSnapshot();
  const style = (center: number, floor: number, width: number, pivot = [center, floor]) => ({
    left: `${(center / 1920) * 100}%`,
    top: `${(floor / 1080) * 100}%`,
    width: `${(width / 1920) * 100}%`,
    transformOrigin: `${((pivot[0] - center) / 1920) * 100}cqw calc(${((pivot[1] - floor) / 1080) * 100}cqw / var(--scene-aspect))`,
  });
  return (
    <div id="props" className="pointer-events-none absolute inset-0 z-[3]">
      {scenery.tea &&
        teaLocations.map(([x, y]) => (
          <img
            className="prop absolute"
            data-scenery="tea"
            key={x}
            crossOrigin="anonymous"
            src={scenery.tea}
            alt=""
            draggable={false}
            style={style(x, y, 68, teaCenter)}
          />
        ))}
      <img
        className="prop absolute"
        data-scenery="food"
        crossOrigin="anonymous"
        src={scenery.food}
        alt=""
        draggable={false}
        style={style(975, 663, 116)}
        hidden
      />
    </div>
  );
}

export function ScenarioActors({ near = false }: { near?: boolean }) {
  const { roles } = stage.useSnapshot();
  const { i18n } = useTranslation();
  return (
    <div id={near ? 'near-actors' : 'actors'} className={near ? 'absolute inset-0 z-[4]' : 'absolute inset-0 z-[1]'}>
      {roles.map((role) => {
        if (Boolean(role.seat?.near) !== near) return null;
        return (
          <div
            key={role.characterId}
            className={
              (role.placeholder ? 'actor placeholder' : 'actor') +
              ' absolute h-(--height) aspect-[var(--ratio)] -translate-x-1/2'
            }
            data-role={role.characterId}
            role="img"
            aria-label={localizedCatalogLabel(role, i18n.language)}
          >
            <div className="layers absolute inset-0 origin-bottom">
              <img data-layer="body" alt="" draggable={false} />
              <img data-layer="eyes" alt="" draggable={false} />
              <img data-layer="mouth" className="mouth" alt="" draggable={false} />
              <img data-layer="headwear" alt="" draggable={false} />
            </div>
            {role.placeholder && <span>{localizedCatalogLabel(role, i18n.language)}</span>}
          </div>
        );
      })}
    </div>
  );
}

export function ScenarioTarget() {
  const __sceneText = useSceneText();
  const { roles } = stage.useSnapshot();
  const { i18n } = useTranslation();
  return (
    <Select
      id="target"
      className="h-action max-w-full text-caption"
      aria-label={__sceneText(($) => $['scene-address-a-character'])}
    >
      <option value="">{__sceneText(($) => $['scene-talk-to-everyone'])}</option>
      {roles.map((role) => (
        <option key={role.characterId} value={role.characterId}>
          {localizedCatalogLabel(role, i18n.language)}
        </option>
      ))}
    </Select>
  );
}

export function ScenarioStances() {
  const __sceneText = useSceneText();
  return (
    <Toolbar
      id="stances"
      role="group"
      className="gap-compact empty:hidden"
      aria-label={__sceneText(($) => $['scene-character-poses'])}
    >
      {stances.useSnapshot().map((stance, index) => (
        <Button
          key={stance.id}
          size="compact"
          variant="outline"
          className="h-auto max-w-full whitespace-normal wrap-anywhere"
          type="button"
          disabled={stance.disabled}
          style={{ order: index }}
          onClick={stance.change}
        >
          {stance.label}
        </Button>
      ))}
    </Toolbar>
  );
}

export function ScenarioHistory() {
  const __sceneText = useSceneText();
  const { i18n } = useTranslation();
  const { roles } = stage.useSnapshot();
  return (
    <ScrollArea
      className="mt-tight max-h-40"
      viewport={{
        role: 'region',
        'aria-label': __sceneText(($) => $['scene-scene-chat-history']),
        className: 'overscroll-contain',
      }}
    >
      <ol id="history" className="grid gap-compact select-text">
        {history.useSnapshot().map((line, index) => {
          const role = line.kind === 'assistant' && roles.find((item) => item.characterId === line.speaker);
          return (
            <li
              key={line.id ?? index}
            >{`${role ? localizedCatalogLabel(role, i18n.language) : line.name}：${line.text}`}</li>
          );
        })}
      </ol>
    </ScrollArea>
  );
}

declare global {
  interface Window {
    scenarioStageView: typeof scenarioStageView;
  }
}
