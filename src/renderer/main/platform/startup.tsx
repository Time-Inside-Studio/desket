import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import lottie, { type AnimationItem } from 'lottie-web/build/player/lottie_light';
import { startupAnimation } from './startup-animation';

const maxFinishSeconds = 0.15;

export function Startup({ settled, onFinish }: { settled: boolean; onFinish: () => void }) {
  const { t } = useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<AnimationItem | null>(null);
  const [staticFrame, setStaticFrame] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);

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
    if (staticFrame) return;
    const fallback = () => setStaticFrame(true);
    try {
      const animation = lottie.loadAnimation({
        container: container.current!,
        renderer: 'svg',
        animationData: startupAnimation(),
        autoplay: true,
        loop: true,
      });
      player.current = animation;
      animation.addEventListener('error', fallback);
      animation.addEventListener('data_failed', fallback);
      animation.addEventListener('complete', onFinish);
      return () => {
        player.current = null;
        animation.destroy();
      };
    } catch {
      fallback();
    }
  }, [staticFrame, onFinish]);

  useEffect(() => {
    if (!settled) return;
    const animation = player.current;
    if (staticFrame || !animation) {
      onFinish();
      return;
    }
    animation.setLoop(false);
    const remainingSeconds = (animation.totalFrames - animation.currentFrame) / animation.frameRate;
    animation.setSpeed(Math.max(1, remainingSeconds / maxFinishSeconds));
  }, [settled, staticFrame, onFinish]);

  return (
    <div className="console-startup" role="status" aria-label={t(($) => $['core-home-loading'])}>
      <div className="console-drawing" ref={container} aria-hidden="true" />
      {staticFrame && <div className="console-static" aria-hidden="true" />}
    </div>
  );
}
