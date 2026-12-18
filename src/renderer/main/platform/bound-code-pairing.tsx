import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import { Button } from '../../shared/ui/button';
import { boundCodeMarks, boundCodeRings } from './bound-code';

export type PairingPhase = 'waiting' | 'connecting' | 'connected';

const centerOrigin = { transformOrigin: '0px 0px' } as const;
const calibrationArc = 'M21.99 -156.46A158 158 0 1 1 -21.99 -156.46';

function boundCodePath(invite: string) {
  return boundCodeMarks(invite).map(({ radius, start, end }) => {
    const point = (angle: number) => `${(radius * Math.cos(angle)).toFixed(2)} ${(radius * Math.sin(angle)).toFixed(2)}`;
    return `M${point(start)}` + (start === end ? 'h0.01' : `A${radius} ${radius} 0 0 1 ${point(end)}`);
  }).join('');
}

export function BoundCodePairing({ invite, phase }: { invite: string; phase: PairingPhase }) {
  const { t } = useTranslation();
  const [compatQr, setCompatQr] = useState(false);
  const [complete, setComplete] = useState(phase === 'connected');
  const waiting = phase === 'waiting';
  const success = phase === 'connected' && complete;
  const marks = useMemo(() => {
    if (!invite) return '';
    try { return boundCodePath(invite); } catch { return ''; }
  }, [invite]);
  const showCompatQr = waiting && (compatQr || (!!invite && !marks));
  useEffect(() => {
    if (phase !== 'connected') { setComplete(false); return; }
    const timer = window.setTimeout(() => setComplete(true), 700);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const color = waiting ? '#6552ce' : success ? '#08785c' : '#c26a0a';
  const label = waiting ? t(($) => $['platform-extra-bound-code-waiting'])
    : success ? t(($) => $['platform-extra-bound-code-success']) : t(($) => $['platform-extra-bound-code-connecting']);
  const outerSpin = waiting
    ? 'motion-safe:animate-[spin_14s_linear_infinite]'
    : success ? '' : 'motion-safe:animate-[spin_3.6s_linear_infinite]';
  return (
    <div className="grid w-full max-w-[352px] justify-items-center gap-2.5">
      {showCompatQr ? (
        <div className="grid aspect-square w-full place-items-center rounded-control border border-border/70 bg-white">
          <QRCodeSVG value={invite} size={288} className="h-auto max-w-full" level="Q" marginSize={4} title={label} />
        </div>
      ) : (
        <svg
          viewBox="0 0 392 392"
          className="block aspect-square w-full rounded-full bg-white shadow-[0_2px_16px_rgb(23_24_50/8%)] ring-1 ring-black/8"
          role="img"
          aria-label={`Desket Bound Code · ${label}`}
        >
          <g transform="translate(196 196)">
            <circle r="178" fill="none" stroke={color} strokeOpacity=".12" strokeWidth="3.6" />
            <g style={centerOrigin} className={outerSpin}>
              <circle
                r="178"
                pathLength="100"
                fill="none"
                stroke={color}
                strokeWidth="3.8"
                strokeLinecap="round"
                strokeDasharray={success ? '35 0 11 0 19 0 27 0 8 0' : '30 5 6 5 14 5 22 5 3 5'}
                className="motion-safe:transition-all motion-safe:duration-500"
              />
              {!success && <circle cx="178" cy="0" r="4.8" fill={color} />}
            </g>
            {waiting ? (
              <g>
                <g fill="none" stroke="#6552ce" strokeOpacity=".06" strokeWidth="1">
                  {boundCodeRings.map(({ radius }) => (
                    <circle key={radius} r={radius} />
                  ))}
                </g>
                <path d={marks} fill="none" stroke="#171832" strokeLinecap="round" strokeWidth="5.6" />
                <path d={calibrationArc} fill="none" stroke="#171832" strokeLinecap="round" strokeWidth="6.4" />
                <circle cx="0" cy="-158" r="4.6" fill="#171832" />
              </g>
            ) : (
              <g fill="none" stroke={color}>
                {[62, 86, 110, 134].map((radius, index) => (
                  <g
                    key={radius}
                    style={centerOrigin}
                    className={
                      success
                        ? ''
                        : index % 2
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
            )}
            <circle
              r="36"
              fill={success ? color : 'white'}
              stroke={waiting ? '#171832' : color}
              strokeWidth="5.2"
              className="motion-safe:transition-colors motion-safe:duration-300"
            />
            {success ? (
              <path d="M-14 0l9.5 9.5L16-11" fill="none" stroke="white" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
            ) : (
              <image href="/assets/icon.png" x="-21" y="-21" width="42" height="42" />
            )}
          </g>
        </svg>
      )}
      <div role="status" className="text-center text-sm font-medium">
        {showCompatQr ? t(($) => $['platform-extra-bound-code-qr-label']) : 'Desket Bound Code'} · {label}
      </div>
      {waiting && marks && <Button variant="outline" size="sm" onClick={() => setCompatQr(!compatQr)}>
        {compatQr ? t(($) => $['platform-extra-bound-code-show']) : t(($) => $['platform-extra-bound-code-qr'])}
      </Button>}
    </div>
  );
}
