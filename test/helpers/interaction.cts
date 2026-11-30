// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {createInteractionRuntime}=require('../../dist/runtime/plugins/interaction-runtime.cjs');
module.exports=function bindInteraction(box){
  if(box.roleInteraction)return;
  box.smoke=true;
  const runtime=createInteractionRuntime({BrowserWindow:class{},sourceDir:__dirname}),context=runtime.create(box);
  if(box.touchWaiter)Object.assign(context.touchWaiter,box.touchWaiter);
  box.roleInteraction={...context,enabled:true};
  return runtime;
};
