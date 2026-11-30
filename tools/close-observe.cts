// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
// Inspect only an explicitly named owned diagnostic endpoint.
const C=require('./close-cdp.cts');
(async()=>{const [port,suffix,expression]=process.argv.slice(2),t=(await C.targets(port)).find(t=>suffix==='main'||t.url.endsWith(suffix));if(!t)throw Error('Owned target not found');const c=await C.connect(t.webSocketDebuggerUrl);try{console.log(JSON.stringify(await c.js(expression),null,2));}finally{c.close();}})().catch(e=>{console.error(e.stack);process.exitCode=1;});
