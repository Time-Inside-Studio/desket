import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import { Button } from '../../shared/ui/button';
import { boundCodeMarks, boundCodeRings } from './bound-code';

export type PairingPhase = 'waiting' | 'connecting' | 'connected';

const centerOrigin = { transformOrigin: '0px 0px' } as const;
const calibrationArc = 'M21.99 -156.46A158 158 0 1 1 -21.99 -156.46';

function boundCodePath(invite: string) {
  return boundCodeMarks(invite)
    .map(({ radius, start, end }) => {
      const point = (angle: number) =>
        `${(radius * Math.cos(angle)).toFixed(4)} ${(radius * Math.sin(angle)).toFixed(4)}`;
      return `M${point(start)}` + (start === end ? 'h0.01' : `A${radius} ${radius} 0 0 1 ${point(end)}`);
    })
    .join('');
}

function PairingRing({ speed }: { speed: number }) {
  const ring = useRef<SVGSVGElement>(null);
  const spin = useRef<Animation>(null);
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const animation = ring.current.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], {
      duration: 14000,
      iterations: Infinity,
    });
    spin.current = animation;
    const sync = () => (reduced.matches ? animation.pause() : animation.play());
    sync();
    reduced.addEventListener('change', sync);
    return () => {
      reduced.removeEventListener('change', sync);
      animation.cancel();
    };
  }, []);
  useEffect(() => {
    const animation = spin.current;
    const from = animation.playbackRate;
    if (from === speed) return;
    const start = performance.now();
    let frame: number;
    function advance(now: number) {
      const progress = Math.min(1, Math.max(0, now - start) / 480);
      animation.updatePlaybackRate(from + (speed - from) * progress * progress * (3 - 2 * progress));
      if (progress < 1) frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [speed]);
  return (
    <svg
      ref={ring}
      viewBox="-196 -196 392 392"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full motion-safe:will-change-transform"
    >
      <circle
        r="178"
        pathLength="100"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeDasharray={speed === 0 ? '35 0 11 0 19 0 27 0 8 0' : '30 5 6 5 14 5 22 5 3 5'}
        className="motion-safe:transition-[stroke-dasharray] motion-safe:duration-500"
      />
      <circle
        cx="178"
        r="4.8"
        fill="currentColor"
        opacity={speed === 0 ? 0 : 1}
        className="motion-safe:transition-opacity"
      />
    </svg>
  );
}

export const BoundCodePairing = memo(function BoundCodePairing({
  invite,
  phase,
}: {
  invite: string;
  phase: PairingPhase;
}) {
  const { t } = useTranslation();
  const [compatQr, setCompatQr] = useState(false);
  const [complete, setComplete] = useState(phase === 'connected');
  const [previousMarks, setPreviousMarks] = useState('');
  const waiting = phase === 'waiting';
  const success = phase === 'connected' && complete;
  const marks = useMemo(() => {
    if (!invite) return '';
    try {
      return boundCodePath(invite);
    } catch {
      return '';
    }
  }, [invite]);
  useEffect(() => {
    if (waiting) {
      setPreviousMarks(marks);
      return;
    }
    const timer = window.setTimeout(() => setPreviousMarks(''), 350);
    return () => window.clearTimeout(timer);
  }, [waiting, marks]);
  const showCompatQr = waiting && (compatQr || (!!invite && !marks));
  useEffect(() => {
    if (phase !== 'connected') {
      setComplete(false);
      return;
    }
    const timer = window.setTimeout(() => setComplete(true), 700);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const color = waiting ? '#6552ce' : success ? '#08785c' : '#c26a0a';
  const label = waiting
    ? t(($) => $['platform-extra-bound-code-waiting'])
    : success
      ? t(($) => $['platform-extra-bound-code-success'])
      : t(($) => $['platform-extra-bound-code-connecting']);
  return (
    <div className="grid w-full max-w-[min(392px,48dvh)] justify-items-center gap-row">
      {showCompatQr ? (
        <div className="grid aspect-square w-full place-items-center rounded-control border border-border/70 bg-white">
          <QRCodeSVG value={invite} size={288} className="h-auto max-w-full" level="Q" marginSize={4} title={label} />
        </div>
      ) : (
        <div
          className="relative aspect-square w-full motion-safe:transition-colors motion-safe:duration-500"
          style={{ color }}
        >
          <PairingRing speed={waiting ? 1 : success ? 0 : 4} />
          <svg
            viewBox="0 0 392 392"
            shapeRendering="geometricPrecision"
            className="block aspect-square w-full rounded-full bg-white shadow-floating ring-1 ring-black/8"
            role="img"
            aria-label={`Desket Bound Code / ${label}`}
          >
            <g transform="translate(196 196)">
              <circle r="178" fill="none" stroke="currentColor" strokeOpacity=".12" strokeWidth="3.6" />
              <g opacity={waiting ? 1 : 0} className="motion-safe:transition-opacity motion-safe:duration-300">
                <g fill="none" stroke="#6552ce" strokeOpacity=".06" strokeWidth="1">
                  {boundCodeRings.map(({ radius }) => (
                    <circle key={radius} r={radius} />
                  ))}
                </g>
                <path
                  d={waiting ? marks : previousMarks}
                  fill="none"
                  stroke="#171832"
                  strokeLinecap="round"
                  strokeWidth="5.6"
                />
                <path d={calibrationArc} fill="none" stroke="#171832" strokeLinecap="round" strokeWidth="6.4" />
                <circle cx="0" cy="-158" r="4.6" fill="#171832" />
              </g>
              <g
                fill="none"
                stroke="currentColor"
                opacity={waiting ? 0 : success ? 0.32 : 1}
                className="motion-safe:transition-opacity motion-safe:duration-500"
              >
                {[62, 86, 110, 134].map((radius, index) => (
                  <g
                    key={radius}
                    style={{ ...centerOrigin, animationPlayState: waiting || success ? 'paused' : 'running' }}
                    className={
                      index % 2
                        ? 'motion-safe:animate-[spin_6.5s_linear_infinite_reverse]'
                        : 'motion-safe:animate-[spin_4.5s_linear_infinite]'
                    }
                  >
                    <circle
                      r={radius}
                      strokeOpacity={0.42 - index * 0.08}
                      strokeWidth="4.8"
                      strokeLinecap="round"
                      strokeDasharray={index % 2 ? '16 14 2 12' : '2 14 8 14'}
                    />
                  </g>
                ))}
              </g>
              <circle
                r="36"
                fill={success ? color : 'white'}
                stroke={waiting ? '#171832' : color}
                strokeWidth="5.2"
                className="motion-safe:transition-colors motion-safe:duration-300"
              />
              <image
                href="/assets/icon.png"
                x="-21"
                y="-21"
                width="42"
                height="42"
                opacity={success ? 0 : 1}
                className="motion-safe:transition-opacity"
              />
              <path
                d="M-14 0l9.5 9.5L16-11"
                fill="none"
                stroke="white"
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength="1"
                strokeDasharray="1"
                strokeDashoffset={success ? 0 : 1}
                className="motion-safe:transition-[stroke-dashoffset] motion-safe:delay-150 motion-safe:duration-300"
              />
            </g>
          </svg>
        </div>
      )}
      <div role="status" className="text-center text-body font-medium">
        {showCompatQr ? t(($) => $['platform-extra-bound-code-qr-label']) : 'Desket Bound Code'} / {label}
      </div>
      {waiting && marks && (
        <Button variant="outline" size="sm" onClick={() => setCompatQr(!compatQr)}>
          {compatQr ? t(($) => $['platform-extra-bound-code-show']) : t(($) => $['platform-extra-bound-code-qr'])}
        </Button>
      )}
    </div>
  );
});
