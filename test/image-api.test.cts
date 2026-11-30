// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const Image=require('../dist/runtime/image-api.cjs'),{Companion}=require('../dist/runtime/companion-runtime.cjs'),{Store,defaults}=require('../dist/runtime/companion-store.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(Buffer.from(s).toString('base64')),decryptString:b=>Buffer.from(b.toString(),'base64').toString()};
function root(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-image-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
async function mock(t,fn){const calls=[],s=http.createServer((req,res)=>{calls.push({method:req.method,url:req.url,auth:req.headers.authorization});fn(req,res);});await listenLoopback(s);t.after(()=>{s.closeAllConnections();s.close();});return {baseUrl:'http://127.0.0.1:'+s.address().port,calls};}
function json(res,value){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));}
test('image configuration migrates old stores and saves secrets separately without contacting provider',async t=>{
  const dir=root(t),old=defaults();delete old.image;fs.writeFileSync(path.join(dir,'companion.json'),JSON.stringify(old));
  const c=new Companion({root:dir,safe});assert.equal(c.store.fatal,false);assert.equal(c.view().image.model,'');
  const d=await c.command('image:save',{baseUrl:'https://images.example/v1/images/generations',apiKey:'image-test-secret',model:'gpt-image-2'});
  assert.equal(d.image.baseUrl,'https://images.example/v1');assert.equal(d.image.hasKey,true);assert.equal(d.image.keyPersisted,true);
  assert.equal(JSON.stringify(d).includes('image-test-secret'),false);assert.equal(fs.readFileSync(path.join(dir,'companion.json'),'utf8').includes('image-test-secret'),false);
  assert.equal(new Companion({root:dir,safe}).secrets.get('image'),'image-test-secret');assert.equal(c.secrets.get('memory'),'');
});
test('image URL validation and origin guard prevent credential forwarding; clear is explicit',async t=>{
  for(const suffix of ['/models/','/chat/completions/','/images/generations/','/images/edits','/'])assert.equal(Image.prepare({baseUrl:'https://a.test/v1'+suffix}).config.baseUrl,'https://a.test/v1');
  for(const baseUrl of ['http://remote.test','https://x.test/?key=secret','https://u:p@x.test','file:///x'])assert.throws(()=>Image.prepare({baseUrl}));
  const c=new Companion({root:root(t),safe});await c.command('image:save',{baseUrl:'https://a.test/v1',apiKey:'test-secret'});
  await assert.rejects(c.command('image:models',{baseUrl:'https://b.test/v1'}),/域名/);await assert.rejects(c.command('image:save',{baseUrl:'https://b.test/v1'}),/域名/);
  assert.equal(c.secrets.get('image'),'test-secret');await c.command('image:save',{baseUrl:'https://b.test/v1',clearKey:true});assert.equal(c.view().image.hasKey,false);
  assert.equal(fs.existsSync(c.secrets.file('image')),false);assert.throws(()=>Image.prepare({baseUrl:'https://a.test',apiKey:'a\nb'}),/密钥/);
});
test('models retrieval is GET-only, lists all IDs, labels heuristic candidates and never saves typed secrets',async t=>{
  const server=await mock(t,(_req,res)=>json(res,{data:[{id:'chat-model'},{id:'gpt-image-2'},{id:'flux-dev'},{id:'chat-model'},{id:'bad\nmodel'},{id:'<img onerror=x>'}]}));
  const c=new Companion({root:root(t),safe}),result=await c.command('image:models',{baseUrl:server.baseUrl+'/v1',apiKey:'transient-test-key'});
  assert.equal(result.models.length,4);assert.deepEqual(result.candidates,['flux-dev','gpt-image-2']);assert.equal(result.verified,false);
  assert.deepEqual(server.calls,[{method:'GET',url:'/v1/models',auth:'Bearer transient-test-key'}]);assert.equal(c.secrets.get('image'),'');assert.equal(c.store.data.image.baseUrl,'');assert.equal(c.store.data.usage.image.success,1);
});
test('root fallback only follows 404/405, and unauthorized errors never retry or leak provider content',async t=>{
  let status=404;const server=await mock(t,(req,res)=>{if(req.url==='/models'){res.statusCode=status;res.end('private-provider-payload');}else json(res,{data:[{id:'imagen-3'}]});});
  const c=new Companion({root:root(t),safe});const result=await c.command('image:models',{baseUrl:server.baseUrl});assert.equal(result.baseUrl,server.baseUrl+'/v1');assert.equal(server.calls.length,2);
  status=403;await assert.rejects(c.command('image:models',{baseUrl:server.baseUrl}),e=>e.message.includes('403')&&e.message.includes('网关')&&!e.message.includes('private-provider'));assert.equal(server.calls.length,3);
});
test('image discovery refuses redirects, malformed, empty and oversized lists',async t=>{
  let mode='redirect';const server=await mock(t,(_req,res)=>{if(mode==='redirect'){res.writeHead(302,{Location:'/v1/models'});res.end();}else if(mode==='large')json(res,{data:'x'.repeat(1048577)});else if(mode==='empty')json(res,{data:[]});else json(res,{models:['x']});});
  for(mode of ['redirect','large','empty','bad'])await assert.rejects(Image.list({config:{baseUrl:server.baseUrl},key:''}));assert.equal(server.calls.length,4);
});
test('cancel and settings changes discard late results without changing stored model',async t=>{
  let arrived;const received=()=>new Promise(r=>arrived=r);const server=await mock(t,(_req,res)=>{arrived();setTimeout(()=>json(res,{data:[{id:'old-image'}]}),80);});
  const c=new Companion({root:root(t),safe}),a=received(),task=c.command('image:models',{baseUrl:server.baseUrl});const rejected=assert.rejects(task,/取消/);await a;await assert.rejects(c.command('image:models',{baseUrl:server.baseUrl}),/尚未结束/);await c.command('image:cancel');await rejected;
  const b=received(),task2=c.command('image:models',{baseUrl:server.baseUrl});const rejected2=assert.rejects(task2,/取消/);await b;await c.command('image:save',{baseUrl:'https://new.test/v1',model:'manual-id'});await rejected2;assert.equal(c.store.data.image.model,'manual-id');
});
test('failed persistence restores the image key; encryption unavailable retains key in memory only',async t=>{
  const dir=root(t),c=new Companion({root:dir,safe});await c.command('image:save',{baseUrl:'https://a.test',apiKey:'old-test'});c.store.fatal=true;c.store.error='test save failure';await assert.rejects(c.command('image:save',{apiKey:'new-test'}),/failure/);assert.equal(c.secrets.get('image'),'old-test');assert.equal(new Companion({root:dir,safe}).secrets.get('image'),'old-test');
  const mem=new Companion({root:root(t),safe:{isEncryptionAvailable:()=>false}});await mem.command('image:save',{baseUrl:'http://127.0.0.1:9000',apiKey:'memory-test'});assert.equal(mem.view().image.hasKey,true);assert.equal(mem.view().image.keyPersisted,false);assert.equal(fs.existsSync(mem.secrets.file('image')),false);
  assert.throws(()=>new Store(path.join(dir,'other')).change(d=>d.image={baseUrl:1,model:''}),/生图/);
});
