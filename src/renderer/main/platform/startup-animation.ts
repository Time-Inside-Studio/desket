const loopEnd = 36;
const canvasWidth = 240;
const canvasHeight = 160;
const segmentLength = 70;
const halfLength = segmentLength / 2;
const speed = (canvasWidth / 2 + canvasHeight + segmentLength) / (loopEnd - 1);
const verticalStart = canvasWidth / 2 / speed;

function frame(time: number, left: number, top: number) {
  return { t: time, s: [left, top, 0], i: { x: [1, 1, 1], y: [1, 1, 1] }, o: { x: [0, 0, 0], y: [0, 0, 0] } };
}

export function startupAnimation() {
  const lines = [
    {
      size: [segmentLength, 2],
      position: [frame(0, -halfLength, 52), frame((canvasWidth + segmentLength) / speed, canvasWidth + halfLength, 52)],
    },
    {
      size: [2, segmentLength],
      position: [frame(verticalStart, 78, -halfLength), frame(loopEnd - 1, 78, canvasHeight + halfLength)],
    },
  ];
  return {
    v: '5.13.0',
    fr: 60,
    ip: 0,
    op: loopEnd,
    w: canvasWidth,
    h: canvasHeight,
    assets: [],
    layers: lines.map(({ size, position }, index) => {
      return {
        ty: 4,
        ind: index + 1,
        ip: 0,
        op: loopEnd,
        st: 0,
        sr: 1,
        ks: {
          a: { a: 0, k: [0, 0, 0] },
          r: { a: 0, k: 0 },
          p: { a: 1, k: position },
          s: { a: 0, k: [100, 100, 100] },
          o: { a: 0, k: 86 },
        },
        shapes: [
          { ty: 'rc', d: 1, p: { a: 0, k: [0, 0] }, s: { a: 0, k: size }, r: { a: 0, k: 1 } },
          { ty: 'fl', c: { a: 0, k: [0, 0, 0, 1] }, o: { a: 0, k: 100 }, r: 1 },
        ],
      };
    }),
  };
}
