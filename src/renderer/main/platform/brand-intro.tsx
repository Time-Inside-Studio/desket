import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import lottie from 'lottie-web/build/player/lottie_light';
import { DesketWordmark } from '../../shared/ui/brand-mark';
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
  op?: number;
  layers: AnimationLayer[];
};

type IconFlight = {
  left: number;
  top: number;
  width: number;
  height: number;
  dx: number;
  dy: number;
  scale: number;
};

const STORAGE_KEY = 'desket.platform.brandIntroSeen';
export const BRAND_INTRO_REPLAY_EVENT = 'desket:replay-brand-intro';
export const BRAND_INTRO_STATE_EVENT = 'desket:brand-intro-state';
const COMPOSITION_WIDTH = 1240;
const MAX_RENDERED_WIDTH = 460;
const VIEWPORT_GUTTER = 64;
const LAYER_SCALE = 0.222814;
const VERTICAL_SLOPE = 0.1025;
const PLAY_END_FRAME = 118;
const LOCKUP_REVEAL_FRAME = 84;
const HOLD_DURATION_MS = 320;
const EXIT_DURATION_MS = 900;
const FINAL_FRAME = 114;

export function shouldShowBrandIntro(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== '1';
  } catch {
    return false;
  }
}

export function setBrandIntroSeen(seen: boolean): void {
  try {
    if (seen) {
      localStorage.setItem(STORAGE_KEY, '1');
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
    window.dispatchEvent(new CustomEvent(BRAND_INTRO_STATE_EVENT));
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function requestBrandIntroReplay(): void {
  window.dispatchEvent(new CustomEvent(BRAND_INTRO_REPLAY_EVENT));
}

function markBrandIntroSeen(): void {
  setBrandIntroSeen(true);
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
  animation.op = PLAY_END_FRAME;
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

function measureIconFlight(sourceEl: HTMLImageElement | null): IconFlight | null {
  if (!sourceEl) return null;
  const targetEl = document.querySelector<HTMLElement>('[data-brand-intro-target="icon"]');
  if (!targetEl) return null;
  const from = sourceEl.getBoundingClientRect();
  const to = targetEl.getBoundingClientRect();
  if (from.width <= 0 || from.height <= 0 || to.width <= 0 || to.height <= 0) {
    return null;
  }
  return {
    left: from.left,
    top: from.top,
    width: from.width,
    height: from.height,
    dx: to.left - from.left,
    dy: to.top - from.top,
    scale: to.width / from.width,
  };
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
  const introIconRef = useRef<HTMLImageElement | null>(null);
  const flyingIconRef = useRef<HTMLImageElement | null>(null);
  const completedRef = useRef(false);
  const [phase, setPhase] = useState<IntroPhase>('playing');
  const [{ height, reducedMotion, width }] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  }));
  const [lockupVisible, setLockupVisible] = useState(reducedMotion);
  const [iconFlight, setIconFlight] = useState<IconFlight | null>(null);
  const animationData = useMemo(() => prepareAnimationForViewport(width, height), [height, width]);

  const finishIntro = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    document.documentElement.removeAttribute('data-brand-intro-flying');
    markBrandIntroSeen();
    setPhase('complete');
    onReveal();
    onComplete();
  }, [onComplete, onReveal]);

  useEffect(() => {
    return () => {
      document.documentElement.removeAttribute('data-brand-intro-flying');
    };
  }, []);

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
      setLockupVisible(true);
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
      const onEnterFrame = (event: { currentTime?: number }) => {
        if ((event.currentTime ?? 0) >= LOCKUP_REVEAL_FRAME) {
          setLockupVisible(true);
        }
      };
      const onLoaded = () => {
        if (!reducedMotion) return;
        animation.goToAndStop(FINAL_FRAME, true);
        holdFinalFrame();
      };
      animation.addEventListener('enterFrame', onEnterFrame);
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
      if (!reducedMotion) {
        const flight = measureIconFlight(introIconRef.current);
        if (flight) {
          document.documentElement.setAttribute('data-brand-intro-flying', '1');
          setIconFlight(flight);
        }
      }
      setPhase('exiting');
    }, HOLD_DURATION_MS);

    return () => window.clearTimeout(exitTimer);
  }, [onReveal, phase, reducedMotion, settled]);

  useEffect(() => {
    if (phase !== 'exiting' || !iconFlight) return;
    const el = flyingIconRef.current;
    if (!el) return;
    const anim = el.animate(
      [
        { transform: 'translate3d(0, 0, 0) scale(1)' },
        { transform: `translate3d(${iconFlight.dx}px, ${iconFlight.dy}px, 0) scale(${iconFlight.scale})` },
      ],
      {
        duration: EXIT_DURATION_MS,
        easing: 'cubic-bezier(0.76, 0, 0.24, 1)',
        fill: 'forwards',
      },
    );
    return () => anim.cancel();
  }, [iconFlight, phase]);

  useEffect(() => {
    if (phase !== 'exiting') return;
    const fallbackTimer = window.setTimeout(finishIntro, reducedMotion ? 260 : EXIT_DURATION_MS + 150);
    return () => window.clearTimeout(fallbackTimer);
  }, [finishIntro, phase, reducedMotion]);

  if (phase === 'complete') {
    return null;
  }

  return (
    <>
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
        <div className="brand-intro__stage">
          <div className="brand-intro__animation" ref={containerRef} />
          <div className="brand-intro__lockup" data-visible={lockupVisible}>
            <img
              ref={introIconRef}
              src="/assets/icon.png"
              className="brand-intro__lockup-icon"
              data-flying={iconFlight !== null}
              width={36}
              height={36}
              alt=""
            />
            <DesketWordmark className="brand-intro__lockup-wordmark" />
          </div>
        </div>
      </div>
      {phase === 'exiting' && iconFlight && (
        <img
          ref={flyingIconRef}
          src="/assets/icon.png"
          className="brand-intro__flying-icon"
          style={{
            left: `${iconFlight.left}px`,
            top: `${iconFlight.top}px`,
            width: `${iconFlight.width}px`,
            height: `${iconFlight.height}px`,
          }}
          alt=""
          aria-hidden="true"
        />
      )}
    </>
  );
}
