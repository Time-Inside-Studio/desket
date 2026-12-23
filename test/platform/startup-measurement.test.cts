const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os'),fs=require('node:fs');

test('startup samples report first, median and nearest-rank p95 separately',async()=>{
  const {summarizeTimings}=await import('../../tools/verify-mygo-runtime.ts');
  const summary=summarizeTimings([{profileReadyMs:5,navigationMs:100},{profileReadyMs:7,navigationMs:10},{navigationMs:30},{navigationMs:20}]);
  assert.deepEqual(summary.profileReadyMs,{firstMs:5,medianMs:6,remainingMedianMs:7,p95Ms:7});
  assert.deepEqual(summary.navigationMs,{firstMs:100,medianMs:25,remainingMedianMs:20,p95Ms:100});
  assert.equal(Object.hasOwn(summary,'chatReadyMs'),false);
});

test('startup verification rejects a missing executable before spawning',async()=>{
  const {verifyRuntime}=await import('../../tools/verify-mygo-runtime.ts');
  await assert.rejects(verifyRuntime(path.join(os.tmpdir(),'desket-nonexistent-runtime-fixture')),/missing its runtime executable/);
  await assert.rejects(verifyRuntime(path.join(os.tmpdir(),'desket-nonexistent-runtime-fixture'),undefined,{archive:'sample.petpkg'}),/requires a sample role/);
  await assert.rejects(verifyRuntime(path.join(os.tmpdir(),'desket-nonexistent-runtime-fixture'),undefined,{disconnect:true}),/requires a sample role/);
});

test('startup verification reviews packages before installing when required', {skip:process.platform==='win32'}, async t=>{
  const {verifyRuntime}=await import('../../tools/verify-mygo-runtime.ts');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-import-verification-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const sample=path.join(root,'sample');fs.mkdirSync(sample);
  fs.writeFileSync(path.join(sample,'character-pack.json'),JSON.stringify({characterId:'test.role',packageVersion:'1.0.0'}));
  const archive=path.join(root,'sample.petpkg');fs.writeFileSync(archive,'fixture');
  fs.writeFileSync(path.join(root,'platform.html'),'');
  const script=path.join(root,'runtime-fixture.cjs');
  fs.writeFileSync(script,[
    "const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline'),{pathToFileURL}=require('node:url');",
    "const status=fs.readFileSync('status.txt','utf8'),preview='fixture-token';let reviewed=false;",
    "const send=message=>process.stdout.write(JSON.stringify(message)+'\\n');",
    "readline.createInterface({input:process.stdin}).on('line',line=>{",
    "  const {method,id,params}=JSON.parse(line);",
    "  if(method==='app.start'){",
    "    send({method:'window.command',params:{id:99,method:'loadURL',args:[pathToFileURL(path.join(process.cwd(),'platform.html')).href]}});",
    "    send({id,result:{}});return;",
    "  }",
    "  if(method!=='renderer.invoke')return;",
    "  const [command,input]=params.args;",
    "  if(params.channel==='platform:chat')send({id,result:{settings:{}}});",
    "  else if(params.channel==='platform:packages'&&command==='preview')send({id,result:{token:preview,packages:[{trust:{status}}]}});",
    "  else if(params.channel==='platform:packages'&&command==='review-install'){",
    "    if(status==='trusted'||input.token!==preview)send({id,error:'unexpected-review'});",
    "    else if(status==='missing-key')send({id,error:'pkg-untrusted-publisher'});",
    "    else{reviewed=true;send({id,result:{approval:'fixture-approval'}});}",
    "  }else if(params.channel==='platform:packages'&&command==='install'){",
    "    const valid=input.token===preview&&(status==='trusted'?!reviewed&&!input.approval:reviewed&&input.approval==='fixture-approval');",
    "    send(valid?{id,result:{ok:true}}:{id,error:'invalid-install'});",
    "  }else if(params.channel==='platform:library'&&command==='portrait')send({id,result:{url:'invalid'},error:'reached-portrait'});",
    "});",
  ].join('\n'));
  const quote=value=>"'"+value.replace(/'/g,"'\\''")+"'";
  fs.writeFileSync(path.join(root,'runtime'),'#!/bin/sh\nexec '+quote(process.execPath)+' '+quote(script)+' "$@"\n',{mode:0o755});
  for(const status of ['trusted','local-unsigned','signed','missing-key']){
    await t.test(status,async()=>{
      fs.writeFileSync(path.join(root,'status.txt'),status);
      await assert.rejects(verifyRuntime(root,sample,{archive}),status==='missing-key'?/pkg-untrusted-publisher/:/reached-portrait/);
    });
  }
});
