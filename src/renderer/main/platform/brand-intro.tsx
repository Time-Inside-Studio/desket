import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import lottie from 'lottie-web/build/player/lottie_light';
import brandAnimation from './brand-intro.json';

type IntroPhase = 'playing' | 'holding' | 'exiting' | 'complete';

type ShapeValue = {
  v: number[][];
};

type ShapeKeyframe = {
  s?: ShapeValue[];
  e?: ShapeValue[];
};

type AnimatedShapePath = {
  ty: 'sh';
  ks: {
    a: number;
    k: ShapeKeyframe[];
  };
};

type ShapeGroup = {
  it?: unknown[];
};

type PositionKeyframe = {
  s: number[];
};

type AnimationLayer = {
  nm: string;
  ks: {
    p: {
      a: number;
      k: number[] | PositionKeyframe[];
    };
  };
  shapes?: ShapeGroup[];
};

type AnimationDocument = {
  layers: AnimationLayer[];
};

const STORAGE_KEY = 'desket.platform.brandIntroSeen';
const COMPOSITION_WIDTH = 1240;
const MAX_RENDERED_WIDTH = 620;
const VIEWPORT_GUTTER = 24;
const LAYER_SCALE = 0.222814;
const VERTICAL_SLOPE = 0.1025;
const HOLD_DURATION_MS = 500;
const FINAL_FRAME = 149;

export function shouldShowBrandIntro(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== '1';
  } catch {
    return false;
  }
}

function markBrandIntroSeen(): void {
  try {
    localStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // ignore storage errors in restricted environments
  }
}

function isAnimatedShapePath(item: unknown): item is AnimatedShapePath {
  if (!item || typeof item !== 'object') {
    return false;
  }

  const shape = item as Partial<AnimatedShapePath>;
  return shape.ty === 'sh' && shape.ks?.a === 1 && Array.isArray(shape.ks.k);
}

function getAnimatedPaths(animation: AnimationDocument, layerName: string): AnimatedShapePath[] {
  const layer = animation.layers.find(({ nm }) => nm === layerName);
  return layer?.shapes?.flatMap(({ it = [] }) => it.filter(isAnimatedShapePath)) ?? [];
}

function offsetPathStart(path: AnimatedShapePath, offsetX: number, offsetY: number) {
  const firstKeyframe = path.ks.k[0];
  const finalShape = firstKeyframe?.e?.[0];
  const startShape = firstKeyframe?.s?.[0];

  if (!finalShape || !startShape) {
    return;
  }

  startShape.v = finalShape.v.map(([x, y]) => [(x ?? 0) + offsetX, (y ?? 0) + offsetY]);
}

function prepareAnimationForViewport(viewportWidth: number, viewportHeight: number) {
  const animation = structuredClone(brandAnimation) as unknown as AnimationDocument;
  const renderedWidth = Math.min(MAX_RENDERED_WIDTH, Math.max(1, viewportWidth - VIEWPORT_GUTTER));
  const fitScale = renderedWidth / COMPOSITION_WIDTH;
  const visibleWidth = viewportWidth / fitScale;
  const visibleHeight = viewportHeight / fitScale;
  const horizontalTravel = visibleWidth / LAYER_SCALE;
  const verticalTravel = visibleHeight / LAYER_SCALE;

  getAnimatedPaths(animation, '时-h').forEach((path) => {
    offsetPathStart(path, -horizontalTravel, 0);
  });

  getAnimatedPaths(animation, '时-v').forEach((path) => {
    offsetPathStart(path, verticalTravel * VERTICAL_SLOPE, -verticalTravel);
  });

  getAnimatedPaths(animation, '临-v').forEach((path) => {
    offsetPathStart(path, -verticalTravel * VERTICAL_SLOPE, verticalTravel);
  });

  const linHorizontal = animation.layers.find(({ nm }) => nm === '临-h');
  const positionKeyframes = linHorizontal?.ks.p.k;

  if (linHorizontal?.ks.p.a === 1 && Array.isArray(positionKeyframes) && typeof positionKeyframes[0] === 'object') {
    positionKeyframes[0].s[0] = visibleWidth;
  }

  return animation;
}

export function BrandIntro({
  settled,
  onReveal,
  onComplete,
}: {
  settled: boolean;
  onReveal: () => void;
  onComplete: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const completedRef = useRef(false);
  const [phase, setPhase] = useState<IntroPhase>('playing');
  const [{ height, reducedMotion, width }] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  }));
  const animationData = useMemo(() => prepareAnimationForViewport(width, height), [height, width]);

  const finishIntro = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    markBrandIntroSeen();
    setPhase('complete');
    onReveal();
    onComplete();
  }, [onComplete, onReveal]);

  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => window.platform.startup?.('paint', performance.now()));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const holdFinalFrame = () => {
      setPhase((current) => (current === 'playing' ? 'holding' : current));
    };

    try {
      const animation = lottie.loadAnimation({
        container,
        renderer: 'svg',
        animationData,
        autoplay: !reducedMotion,
        loop: false,
        rendererSettings: {
          preserveAspectRatio: 'xMidYMid meet',
          progressiveLoad: false,
          hideOnTransparent: true,
        },
      });
      const onLoaded = () => {
        if (!reducedMotion) return;
        animation.goToAndStop(FINAL_FRAME, true);
        holdFinalFrame();
      };
      animation.addEventListener('complete', holdFinalFrame);
      animation.addEventListener('DOMLoaded', onLoaded);
      animation.addEventListener('error', finishIntro);
      animation.addEventListener('data_failed', finishIntro);
      return () => {
        animation.destroy();
      };
    } catch {
      finishIntro();
      return;
    }
  }, [animationData, finishIntro, reducedMotion]);

  useEffect(() => {
    if (phase !== 'holding' || !settled) return;

    const exitTimer = window.setTimeout(() => {
      markBrandIntroSeen();
      onReveal();
      setPhase('exiting');
    }, HOLD_DURATION_MS);

    return () => window.clearTimeout(exitTimer);
  }, [onReveal, phase, settled]);

  useEffect(() => {
    if (phase !== 'exiting') return;
    const fallbackTimer = window.setTimeout(finishIntro, reducedMotion ? 260 : 1050);
    return () => window.clearTimeout(fallbackTimer);
  }, [finishIntro, phase, reducedMotion]);

  if (phase === 'complete') {
    return null;
  }

  return (
    <div
      className="brand-intro"
      data-phase={phase}
      aria-hidden="true"
      onAnimationEnd={(event) => {
        if (event.currentTarget === event.target && phase === 'exiting') {
          finishIntro();
        }
      }}
    >
      <div className="brand-intro__animation" ref={containerRef} />
    </div>
  );
}
