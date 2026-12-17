'use strict';
const {profiles}=require('../../expression.js');
type ExpressionProfile = { eyes: string; mouth: string; blush?: boolean; blushVariant?: string };
type AppearancePose = { back?: boolean; runtimeEyes?: Record<string, unknown>; runtimeMouths?: Record<string, unknown>; expressionBlush?: Record<string, unknown>; runtimeBlush?: unknown };
type Appearance = { composition?: { poses?: Record<string, AppearancePose> } };
// Only advertise expressions whose layers exist for the current pose. The
// renderer can fall back to neutral but that is not the requested expression.
function expressions(appearance: Appearance,pose: string): string[]{
 const info=appearance?.composition?.poses?.[pose];if(!info||info.back)return [];
 const expressionProfiles=profiles as Record<string,ExpressionProfile>;
 return Object.entries(expressionProfiles).filter(([name,p])=>name!=='sleep'&&typeof info.runtimeEyes?.[p.eyes]==='string'&&!!info.runtimeEyes[p.eyes]&&Array.isArray(info.runtimeMouths?.[p.mouth])&&(info.runtimeMouths[p.mouth] as unknown[]).some(Boolean)&&(!p.blush||!!(p.blushVariant&&info.expressionBlush?.[p.blushVariant]||info.runtimeBlush))).map(([name])=>name);
}
module.exports={expressions};
