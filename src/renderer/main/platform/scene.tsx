import React, { memo, useContext, useMemo, useRef, useState } from 'react';
import { hitSceneLayer } from './scene-hit.mts';
import { ThemeContext } from './theme';
import { useTranslation } from 'react-i18next';

type InteractiveLayer = { bits: Uint8Array; characterId: string; name: string };

export const CollectionScene = memo(function CollectionScene({ layers, onLaunch, busy, onResourceError }: any) {
  const theme = useContext(ThemeContext);
  const scene = useMemo(
    () => ({
      ...theme.scene,
      backgroundUrl: theme.resources[theme.scene.background],
      logoUrl: theme.resources[theme.scene.logo?.asset],
      creditUrl: theme.resources[theme.scene.credit?.asset],
      layers,
    }),
    [theme, layers],
  );
  return (
    <CollectionSceneImages
      scene={scene}
      theme={theme}
      busy={busy}
      onLaunch={onLaunch}
      onResourceError={onResourceError}
    />
  );
});

function CollectionSceneImages({ scene, theme, busy, onLaunch, onResourceError }: any) {
  const { t } = useTranslation();
  const stage = useRef<HTMLDivElement>(null);
  const reportedThemeError = useRef(false);
  const [hover, setHover] = useState<string | null>(null);
  const [backgroundReady, setBackgroundReady] = useState(false);
  const [loadedLayers, setLoadedLayers] = useState<ReadonlySet<string>>(new Set());
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(new Set());
  const layers = useMemo(
    () => scene.layers.map((c: any) => ({ ...c, bits: Uint8Array.from(atob(c.mask), (v) => v.charCodeAt(0)) })),
    [scene],
  );
  const visibleLayers = layers.filter((layer: any) => !failedImages.has(layer.imageUrl));
  const interactiveLayers: InteractiveLayer[] = visibleLayers.filter((layer: any) =>
    loadedLayers.has(layer.characterId),
  );

  function imageFailed(url: string) {
    setFailedImages((images) => new Set(images).add(url));
    if (theme?.scene && !reportedThemeError.current) {
      reportedThemeError.current = true;
      onResourceError();
    }
  }

  function hit(event: any) {
    if (!backgroundReady) return null;
    const rect = stage.current!.getBoundingClientRect(),
      x = (event.clientX - rect.x) / rect.width,
      y = (event.clientY - rect.y) / rect.height;
    return hitSceneLayer(interactiveLayers, x, y);
  }
  const hovered = interactiveLayers.find((layer) => layer.characterId === hover);
  const rect = (box: any) => ({
    left: box.x / 19.2 + '%',
    top: box.y / 10.8 + '%',
    width: box.width / 19.2 + '%',
    height: box.height / 10.8 + '%',
  });
  if (!scene.backgroundUrl || failedImages.has(scene.backgroundUrl)) return null;

  return (
    <>
      <div
        ref={stage}
        className={
          'collection-stage relative isolate w-full [aspect-ratio:16/9] overflow-hidden cursor-default rounded-[10px] bg-[#202126] shadow-[0_3px_12px_#00000010] ' +
          (hovered ? 'has-target' : '')
        }
        role="group"
        aria-label={t(($) => $['platform-extra-collection-scene'])}
        data-runtime-component="PackageLayeredScene"
        onPointerMove={(event) => {
          const next = hit(event)?.characterId || null;
          if (next !== hover) setHover(next);
        }}
        onPointerLeave={() => setHover(null)}
        onClick={(event) => {
          const target = hit(event);
          if (!target || busy) return;
          onLaunch(target.characterId);
        }}
      >
        <img
          className="scene-background pointer-events-none absolute inset-0 h-full w-full select-none"
          src={scene.backgroundUrl}
          fetchPriority="high"
          alt=""
          draggable={false}
          onLoad={() => setBackgroundReady(true)}
          onError={() => imageFailed(scene.backgroundUrl)}
        />
        {visibleLayers.map((c: any) => (
          <img
            key={c.characterId}
            className={
              'scene-layer pointer-events-none absolute inset-0 h-full w-full select-none ' +
              (hover === c.characterId ? 'hovered' : '')
            }
            data-scene-character={c.characterId}
            src={c.imageUrl}
            alt=""
            draggable={false}
            onLoad={() => setLoadedLayers((ids) => new Set(ids).add(c.characterId))}
            onError={() => imageFailed(c.imageUrl)}
          />
        ))}
        {scene.logoUrl && !failedImages.has(scene.logoUrl) && (
          <img
            className="scene-logo pointer-events-none absolute select-none"
            style={rect(scene.logo)}
            src={scene.logoUrl}
            alt={theme.name}
            draggable={false}
            onError={() => imageFailed(scene.logoUrl)}
          />
        )}
        {scene.creditUrl && !failedImages.has(scene.creditUrl) && (
          <img
            className="scene-credit pointer-events-none absolute select-none"
            style={rect(scene.credit)}
            src={scene.creditUrl}
            alt={theme.credit}
            draggable={false}
            onError={() => imageFailed(scene.creditUrl)}
          />
        )}
        {hovered ? (
          <span className="scene-tooltip pointer-events-none absolute right-4 bottom-4 rounded-[5px] border border-[#ffffff36] bg-[#111d] px-[12px] py-[8px] text-[11px] text-white">
            {t(($) => $['platform-extra-scene-start'], { name: hovered.name })}
          </span>
        ) : backgroundReady && interactiveLayers.length > 0 ? (
          <span className="scene-hint pointer-events-none absolute right-4 bottom-4 rounded-[5px] border border-[#ffffff36] bg-[#111d] px-[12px] py-[8px] text-[11px] text-white">
            {t(($) => $['platform-extra-scene-hint'])}
          </span>
        ) : null}
      </div>
      {backgroundReady && interactiveLayers.length > 0 && (
        <div className="scene-accessibility-note leading-[1.8] text-[10px] text-muted-foreground m-[10px_0_18px]">
          {t(($) => $['platform-extra-scene-cards'])}
        </div>
      )}
    </>
  );
}
