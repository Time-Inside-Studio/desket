// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Harness=require('../../dist/runtime/platform/package-sdk-test.cjs'),types=require('../../tools/generate-package-sdk-types.cts');
function project(t,manifest,source){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-sdk-fixture-')),payload=path.join(root,'payload');fs.mkdirSync(payload);fs.writeFileSync(path.join(payload,'main.js'),source);
 const file=path.join(root,'project.json');fs.writeFileSync(file,JSON.stringify({format:'pet-package-manager-project',version:1,source:'payload',manifest}));
 t.after(()=>{const base=fs.realpathSync(os.tmpdir()),real=fs.realpathSync(root),relative=path.relative(base,real);assert.ok(relative.startsWith('pet-sdk-fixture-')&&!relative.includes(path.sep));fs.rmSync(real,{recursive:true,force:true});});return file;
}
test('offline SDK test runs public example in a fresh signed sandbox and enforces grants',async t=>{
 const manifest=JSON.parse(fs.readFileSync('docs/package-examples/counter/manifest.json','utf8')),source=fs.readFileSync('docs/package-examples/counter/payload/main.js','utf8'),file=project(t,manifest,source);
 await assert.rejects(Harness.run({projectFile:file,permissions:[],command:'example.counter.next'}),/pkg-permission-required/);
 const input={projectFile:file,permissions:manifest.permissions.map(p=>p.id),command:'example.counter.next'};
 assert.deepEqual((await Harness.run(input)).result,{count:1});assert.deepEqual((await Harness.run(input)).result,{count:1});
});
test('offline SDK test denies network and only exposes synthetic state',async t=>{
 const manifest=JSON.parse(fs.readFileSync('docs/package-examples/summary/manifest.json','utf8'));manifest.dependencies=[];manifest.permissions.push({id:'network.request',purpose:'测试',required:true,origins:['https://example.invalid']});manifest.contributions=[{id:'example.summary.test',kind:'command',title:'测试'}];
 const source=`import {commands,network,state} from '@pet/sdk';export function start(){commands.register('example.summary.test',async()=>{let denied;try{await network.request('https://example.invalid/')}catch(e){denied=String(e)}return {state:await state.read('platform'),denied}});}`;
 const file=project(t,manifest,source),result=await Harness.run({projectFile:file,permissions:manifest.permissions.map(p=>p.id),targets:['platform'],command:'example.summary.test'});
 assert.deepEqual(result.result,{state:{simulated:true,target:'platform'},denied:'pkg-sdk-test-offline'});
});
test('manual task executes through the real task permission and ignores its result',async t=>{
 const manifest=JSON.parse(fs.readFileSync('docs/package-examples/task/manifest.json','utf8')),source=fs.readFileSync('docs/package-examples/task/payload/main.js','utf8'),file=project(t,manifest,source);
 const result=await Harness.run({projectFile:file,permissions:manifest.permissions.map(p=>p.id),task:'example.task.tick'});assert.deepEqual(result.result,{status:'completed'});
 await assert.rejects(Harness.run({projectFile:file,permissions:manifest.permissions.map(p=>p.id),task:'example.task.unknown'}),/pkg-task-unavailable/);
});
test('offline interaction uses scoped synthetic roles and real world result validation',async t=>{
 const manifest=JSON.parse(fs.readFileSync('docs/package-examples/interaction/manifest.json','utf8')),source=fs.readFileSync('docs/package-examples/interaction/payload/main.js','utf8'),file=project(t,manifest,source);
 const participants=[{instanceId:'one',characterId:'test.one',name:'One'},{instanceId:'two',characterId:'test.two',name:'Two'}],input={projectFile:file,permissions:['interaction.handle'],targets:['character:test.one','character:test.two'],interaction:'example.interaction.hello',participants};
 const result=await Harness.run(input);assert.equal(result.operation,'interaction');assert.deepEqual(result.result,{status:'completed',simulated:true,turns:participants.map(p=>({instanceId:p.instanceId,text:'大家好，很高兴见到你们！'}))});
 await assert.rejects(Harness.run({...input,targets:['character:test.one']}),/pkg-target-denied/);
 await assert.rejects(Harness.run({...input,participants:[participants[0],participants[0]]}),/pkg-sdk-test-input/);
 await assert.rejects(Harness.run({...input,task:'example.task.tick'}),/pkg-sdk-test-input/);
 const invalid=project(t,manifest,`import {interactions} from '@pet/sdk';export function start(){interactions.register('example.interaction.hello',()=>({turns:[{instanceId:'other',text:'bad'}]}));}`);
 await assert.rejects(Harness.run({...input,projectFile:invalid}),/pkg-sdk-test-interaction-failed/);
 const cli=require('node:child_process').spawnSync(process.execPath,['tools/manage-packages.cts','test','--project='+file,'--permissions=interaction.handle','--targets=character:test.one,character:test.two','--interaction=example.interaction.hello','--participants='+JSON.stringify(participants)],{cwd:path.resolve('.'),encoding:'utf8',windowsHide:true,timeout:30000});
 assert.equal(cli.status,0,cli.stderr);assert.deepEqual(JSON.parse(cli.stdout).result,result.result);
});
test('SDK 0.6 capability query reports grants and exact scopes without granting access',async t=>{
 const manifest=JSON.parse(fs.readFileSync('docs/package-examples/counter/manifest.json','utf8'));manifest.sdk='^0.6.0';manifest.permissions.push({id:'state.read',purpose:'测试',required:false},{id:'network.request',purpose:'测试',required:false,origins:['https://example.com']});
 const source=`import {commands,capabilities} from '@pet/sdk';export function start(){commands.register('example.counter.next',async()=>({storage:await capabilities.has('storage.read'),state:await capabilities.has('state.read','character:test.one'),other:await capabilities.has('state.read','character:test.two'),network:await capabilities.has('network.request','https://example.com'),unknownOrigin:await capabilities.has('network.request','https://example.org'),task:await capabilities.has('task.run')}));}`;
 const file=project(t,manifest,source),input={projectFile:file,permissions:['storage.read','storage.write','ui.contribute','state.read','network.request'],targets:['character:test.one'],command:'example.counter.next'};
 assert.deepEqual((await Harness.run(input)).result,{storage:true,state:true,other:false,network:true,unknownOrigin:false,task:false});
 assert.deepEqual((await Harness.run({...input,permissions:['storage.read','storage.write','ui.contribute']})).result,{storage:true,state:false,other:false,network:false,unknownOrigin:false,task:false});
 const old=structuredClone(manifest);old.sdk='^0.5.0';const oldFile=project(t,old,source);await assert.rejects(Harness.run({...input,projectFile:oldFile}),/pkg-plugin-runtime/);
});
test('author CLI runs the same isolated SDK harness',async t=>{
 const manifest=JSON.parse(fs.readFileSync('docs/package-examples/counter/manifest.json','utf8')),source=fs.readFileSync('docs/package-examples/counter/payload/main.js','utf8'),file=project(t,manifest,source);
 const result=require('node:child_process').spawnSync(process.execPath,['tools/manage-packages.cts','test','--project='+file,'--permissions='+manifest.permissions.map(p=>p.id).join(','),'--command=example.counter.next'],{cwd:path.resolve('.'),encoding:'utf8',windowsHide:true,timeout:30000});
 assert.equal(result.status,0,result.stderr);const output=JSON.parse(result.stdout);assert.equal(output.offline,true);assert.deepEqual(output.result,{count:1});
});
test('public scoped storage example requires explicit simulated storage targets',async t=>{
 const manifest=JSON.parse(fs.readFileSync('docs/package-examples/scoped-storage/manifest.json','utf8')),source=fs.readFileSync('docs/package-examples/scoped-storage/payload/main.js','utf8'),file=project(t,manifest,source);
 const input={projectFile:file,permissions:manifest.permissions.map(p=>p.id),targets:['platform'],command:'example.scoped.count'};
 assert.deepEqual((await Harness.run(input)).result,[]);
 const targets=['platform','character:test.one','profile:11111111-1111-4111-8111-111111111111','world:22222222-2222-4222-8222-222222222222'];
 const result=await Harness.run({...input,storageTargets:targets});assert.deepEqual(result.result,targets.map(target=>({kind:target.split(':')[0],label:'Simulated '+target,count:1})));
 assert.deepEqual((await Harness.run({...input,storageTargets:targets})).result,result.result);
 await assert.rejects(Harness.run({...input,storageTargets:['profile:not-a-uuid']}),/pkg-sdk-test-input/);
 const cli=require('node:child_process').spawnSync(process.execPath,['tools/manage-packages.cts','test','--project='+file,'--permissions='+input.permissions.join(','),'--storage-targets='+targets.join(','),'--command='+input.command],{cwd:path.resolve('.'),encoding:'utf8',windowsHide:true,timeout:30000});
 assert.equal(cli.status,0,cli.stderr);assert.deepEqual(JSON.parse(cli.stdout).result,result.result);
});
test('offline harness installs locked dependencies in order with independent explicit grants',async t=>{
 const read=name=>({manifest:JSON.parse(fs.readFileSync('docs/package-examples/'+name+'/manifest.json','utf8')),source:fs.readFileSync('docs/package-examples/'+name+'/payload/main.js','utf8')});
 const provider=read('provider'),consumer=read('provider-client'),providerFile=project(t,provider.manifest,provider.source),consumerFile=project(t,consumer.manifest,consumer.source);
 const input={projectFile:consumerFile,permissions:['service.call','ui.contribute'],command:'example.transform-client.run'};
 await assert.rejects(Harness.run(input),/pkg-dependency/);
 const dependency={project:providerFile,permissions:[],targets:[]};await assert.rejects(Harness.run({...input,dependencies:[dependency]}),/pkg-permission-required/);
 dependency.permissions=['service.provide'];const result=await Harness.run({...input,dependencies:[dependency]});assert.deepEqual(result.result,{text:'HELLO'});
 const extra=read('counter'),extraFile=project(t,extra.manifest,extra.source);await assert.rejects(Harness.run({...input,dependencies:[dependency,{project:extraFile,permissions:extra.manifest.permissions.map(p=>p.id),targets:[]}]}),/pkg-sdk-test-unused-dependency/);
 const cli=require('node:child_process').spawnSync(process.execPath,['tools/manage-packages.cts','test','--project='+consumerFile,'--permissions=service.call,ui.contribute','--dependencies='+JSON.stringify([dependency]),'--command=example.transform-client.run'],{cwd:path.resolve('.'),encoding:'utf8',windowsHide:true,timeout:30000});
 assert.equal(cli.status,0,cli.stderr);assert.deepEqual(JSON.parse(cli.stdout).result,{text:'HELLO'});
});
test('offline dependency scope grants do not leak across plugins',async t=>{
 const provider=JSON.parse(fs.readFileSync('docs/package-examples/provider/manifest.json','utf8')),consumer=JSON.parse(fs.readFileSync('docs/package-examples/provider-client/manifest.json','utf8'));
 for(const manifest of [provider,consumer]){manifest.sdk='^0.10.0';manifest.permissions.push({id:'storage.read',purpose:'Read synthetic scopes',required:true});}
 const providerFile=project(t,provider,`import {providers,storage} from '@pet/sdk';export function start(){providers.register('example.transform.upper',async()=>({scopes:(await storage.scopes()).map(s=>s.label)}));}`);
 const consumerFile=project(t,consumer,`import {commands,services,storage} from '@pet/sdk';export function start(){commands.register('example.transform-client.run',async()=>({own:(await storage.scopes()).map(s=>s.label),dependency:await services.call('example.transform.upper',{})}));}`);
 const dependency={project:providerFile,permissions:['service.provide','storage.read'],targets:[],storageTargets:['character:test.one']};
 const input={projectFile:consumerFile,permissions:['service.call','ui.contribute','storage.read'],storageTargets:['platform'],dependencies:[dependency],command:'example.transform-client.run'};
 assert.deepEqual((await Harness.run(input)).result,{own:['Simulated platform'],dependency:{scopes:['Simulated character:test.one']}});
 const without={...dependency};delete without.storageTargets;assert.deepEqual((await Harness.run({...input,dependencies:[without]})).result,{own:['Simulated platform'],dependency:{scopes:[]}});
 await assert.rejects(Harness.run({...input,dependencies:[{...dependency,storageTargets:['world:invalid']}]}),/pkg-sdk-test-input/);
});
test('public type declarations stay generated and match the worker export names',()=>{
 const worker=fs.readFileSync('dist/runtime/platform/package-plugin-worker.cjs','utf8'),declared=[...worker.matchAll(/export const (\w+)=Object\.freeze/g)].map(m=>m[1]);
 assert.deepEqual(types.names,declared);assert.equal(fs.readFileSync('docs/package-sdk/pet-sdk.d.ts','utf8'),types.generate());
});
