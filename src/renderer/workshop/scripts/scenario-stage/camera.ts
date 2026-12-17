'use strict';

type UpperBodyCameraInput = { width: number; height: number; center: number; headTop: number; torsoBottom: number; bodyWidth: number };
type UpperBodyCamera = { x: number; y: number; zoom: number };

function frameUpperBody({width,height,center,headTop,torsoBottom,bodyWidth}: UpperBodyCameraInput): UpperBodyCamera {
  const zoom = Math.min(2.6, height * .65 / (torsoBottom - headTop), width * .92 / bodyWidth);
  const headroom = height * .085 - headTop * zoom;
  const bottomLimit = height * .735 - torsoBottom * zoom;
  const leftLimit = width * .04 - (center - bodyWidth / 2) * zoom;
  const rightLimit = width * .96 - (center + bodyWidth / 2) * zoom;
  const backedX = Math.min(0, Math.max(width * (1 - zoom), width * .5 - center * zoom));
  const backedY = Math.min(0, Math.max(height * (1 - zoom), headroom));
  const x = Math.max(leftLimit, Math.min(rightLimit, backedX));
  const y = Math.max(headroom, Math.min(bottomLimit, backedY));
  return {x,y,zoom};
}

if (typeof module !== 'undefined') module.exports = {frameUpperBody};
