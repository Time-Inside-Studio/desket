// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {profiles}=require('../../expression.js');
// Only advertise expressions whose layers exist for the current pose. The
// renderer can fall back to neutral but that is not the requested expression.
function expressions(appearance,pose){
 const info=appearance?.composition?.poses?.[pose];if(!info||info.back)return [];
 return Object.entries(profiles).filter(([name,p])=>name!=='sleep'&&typeof info.runtimeEyes?.[p.eyes]==='string'&&!!info.runtimeEyes[p.eyes]&&Array.isArray(info.runtimeMouths?.[p.mouth])&&info.runtimeMouths[p.mouth].some(Boolean)&&(!p.blush||!!(p.blushVariant&&info.expressionBlush?.[p.blushVariant]||info.runtimeBlush))).map(([name])=>name);
}
module.exports={expressions};
