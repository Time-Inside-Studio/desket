/* oxlint-disable eslint/no-unused-vars */
'use strict';

function stageVoiceSample(pitch: number): string {
  const rate = 22050, count = Math.floor(rate * .11);
  const buffer = new ArrayBuffer(44 + count * 2), bytes = new DataView(buffer);
  const tag = (offset: number, text: string) => Array.from(text).forEach((letter, index) => bytes.setUint8(offset + index, letter.charCodeAt(0)));
  tag(0, 'RIFF');
  bytes.setUint32(4, buffer.byteLength - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  bytes.setUint32(16, 16, true);
  bytes.setUint16(20, 1, true);
  bytes.setUint16(22, 1, true);
  bytes.setUint32(24, rate, true);
  bytes.setUint32(28, rate * 2, true);
  bytes.setUint16(32, 2, true);
  bytes.setUint16(34, 16, true);
  tag(36, 'data');
  bytes.setUint32(40, count * 2, true);
  let phase = 0;
  for (let index = 0; index < count; index++) {
    const progress = index / count;
    phase += 2 * Math.PI * pitch * (1 - .17 * progress) / rate;
    const envelope = Math.min(1, progress / .12) * (1 - progress) ** 1.4;
    const sample = Math.sin(phase) * .28 + Math.sin(phase * 2) * .22 + Math.sin(phase * 3) * .14 + Math.sin(phase * 5) * .06;
    bytes.setInt16(44 + index * 2, Math.round(32767 * sample * envelope), true);
  }
  return URL.createObjectURL(new Blob([buffer], {type:'audio/wav'}));
}

function createStageVoice(source: string | null | undefined, pitch: number, failed: () => void, allowFallback = true): HTMLAudioElement {
  const player = new Audio();
  let generated;
  function useFallback() {
    generated ??= stageVoiceSample(pitch);
    player.src = generated;
  }
  player.preload = 'auto';
  player.addEventListener('error', () => {
    if (allowFallback && !generated) useFallback();
    else failed();
  });
  if (source) player.src = source;
  else if (allowFallback) useFallback();
  else failed();
  window.addEventListener('pagehide', () => { if (generated) URL.revokeObjectURL(generated); }, {once:true});
  return player;
}
