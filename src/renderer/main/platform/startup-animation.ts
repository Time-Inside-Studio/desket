export const loopEnd = 36;
export const outroEnd = 51;

const lines = [
  [120, 28, 176, 2, 0],
  [32, 80, 2, 104, 2],
  [208, 80, 2, 104, 4],
  [120, 132, 176, 2, 6],
  [120, 49, 176, 2, 3],
  [78, 90, 2, 82, 5],
  [55, 65, 23, 4, 6],
  [53, 78, 19, 4, 7],
  [55, 91, 23, 4, 8],
  [123, 70, 56, 6, 4],
  [143, 89, 96, 4, 6],
  [133, 103, 76, 4, 8],
];

function frame(time: number, ...values: number[]) {
  return { t: time, s: values, i: { x: [0.32], y: [1] }, o: { x: [0.45], y: [0] } };
}

export function startupAnimation() {
  return {
    v: '5.13.0', fr: 60, ip: 0, op: outroEnd, w: 240, h: 160, assets: [],
    layers: lines.map(([left, top, width, height, delay], index) => {
      const vertical = height > width;
      const scale = (time: number, length: number) => frame(time, vertical ? 100 : length, vertical ? length : 100, 100);
      const opacity = index < 6 ? 42 : 86;
      return {
        ty: 4, ind: index + 1, ip: 0, op: outroEnd, st: 0, sr: 1,
        ks: {
          a: { a: 0, k: [0, 0, 0] }, r: { a: 0, k: 0 },
          p: { a: 1, k: [frame(loopEnd, left, top, 0), frame(49, 120, 80, 0)] },
          s: { a: 1, k: [scale(delay, 55), scale(delay + 12, 100), scale(delay + 27, 55), scale(loopEnd, 55), scale(49, 0)] },
          o: { a: 1, k: [frame(0, opacity * 0.65), frame(delay + 12, opacity), frame(loopEnd, opacity * 0.65), frame(49, 0)] },
        },
        shapes: [
          { ty: 'rc', d: 1, p: { a: 0, k: [0, 0] }, s: { a: 0, k: [width, height] }, r: { a: 0, k: 3 } },
          { ty: 'fl', c: { a: 0, k: [0, 0, 0, 1] }, o: { a: 0, k: 100 }, r: 1 },
        ],
      };
    }),
  };
}
