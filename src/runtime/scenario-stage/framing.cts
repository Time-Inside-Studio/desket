// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const {fileURLToPath} = require('node:url');

function addCloseups(cast, geometry) {
  const bounds = source => geometry.bounds(fileURLToPath(source), false, true);
  for (const actor of cast) for (const look of Object.values(actor.wardrobe?.looks ?? {default:actor})) {
    for (const [stance, pose] of Object.entries(look.poses)) {
      if (pose.closeup) continue;
      try {
        const body = bounds(pose.body);
        let headwear = body;
        if (pose.headwear) try { headwear = bounds(pose.headwear); } catch {}
        const headTop = Math.min(body.top, headwear.top);
        const torsoRatio = stance.endsWith('sitting') ? .66 : .55;
        pose.closeup = {
          top:headTop / pose.height,
          bottom:(body.top + (body.bottom - body.top) * torsoRatio) / pose.height,
          left:Math.min(body.left, headwear.left) / pose.width,
          right:Math.max(body.right, headwear.right) / pose.width,
        };
      } catch {}
    }
  }
}

module.exports = {addCloseups};
