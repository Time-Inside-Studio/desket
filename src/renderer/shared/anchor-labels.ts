import type { CreativeSelector } from './creative-text';

export const anchorLabels: Record<string, CreativeSelector> = {
  feet: ($) => $['creative-feet'],
  speech: ($) => $['creative-speech'],
  head: ($) => $['creative-head-support'],
  grip: ($) => $['creative-drag-grip'],
  edgeLeft: ($) => $['creative-left-edge-peek'],
  edgeRight: ($) => $['creative-right-edge-peek'],
  edgeBottom: ($) => $['creative-bottom-edge-peek'],
  badge: ($) => $['creative-badge-anchor'],
  toolbar: ($) => $['creative-toolbar-anchor'],
  composer: ($) => $['creative-input-anchor'],
};
