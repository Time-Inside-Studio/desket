// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
// Runs in development Electron, or against a packaged app via ELECTRON_RUN_AS_NODE.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const app=process.type==='browser'?require('electron').app:null;
if(app){const isolated=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-foundation-runtime-'));app.setPath('userData',isolated);app.setPath('sessionData',isolated);}
const root=path.resolve(process.argv.find(a=>a.startsWith('--app-root='))?.slice(11)||path.join(__dirname,'..'));
async function verify(){
  const {chatRequest}=require(path.join(root,'dist/runtime/model-transport.cjs')),{MemorySearch}=require(path.join(root,'dist/runtime/memory-search.cjs')),V=require(path.join(root,'dist/runtime/validation.cjs'));
  V.assert('memoryCandidate',{text:'合成资料',quote:'资料'},'validation');
  const search=new MemorySearch([{id:'synthetic',text:'Minecraft',topics:[],importance:1,updated:1}]);assert.equal(search.search('mine')[0].id,'synthetic');
  let count=0;const server=http.createServer(async(req,res)=>{for await(const chunk of req){}count++;res.end(JSON.stringify({choices:[{message:{content:'合成回复'},finish_reason:'stop'}]}));});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));let diagnostic;
  try{const data=await chatRequest('http://127.0.0.1:'+server.address().port+'/v1',{body:{model:'synthetic',max_tokens:10,messages:[{role:'user',content:'runtime check'}]},onDiagnostic:d=>diagnostic=d});assert.equal(data.choices[0].message.content,'合成回复');assert.equal(diagnostic.compatibility,false);assert.equal(count,1);}
  finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
  const report={ok:true,synthetic:true,electron:process.versions.electron||null,node:process.version,validation:true,memorySearch:true,modelSdk:diagnostic,dependencies:Object.fromEntries(['ajv','minisearch','ai','@ai-sdk/openai-compatible','zod'].map(name=>[name,JSON.parse(fs.readFileSync(path.join(root,'node_modules',name,'package.json'),'utf8')).version]))};
  const out=process.argv.find(a=>a.startsWith('--out='))?.slice(6);if(out){fs.mkdirSync(path.dirname(path.resolve(out)),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2));}console.log(JSON.stringify(report));
}
verify().then(()=>app?.exit(0)).catch(()=>{console.error('Foundation runtime verification failed');if(app)app.exit(1);else process.exitCode=1;});
