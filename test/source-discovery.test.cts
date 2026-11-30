// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const {discover}=require('../tools/source-discovery.cts');
function fixture(t){
  const temp=fs.realpathSync(os.tmpdir()),base=fs.mkdtempSync(path.join(temp,'platform-discovery-')),root=path.join(base,'project');
  t.after(()=>{assert.equal(path.dirname(fs.realpathSync(base)),temp);fs.rmSync(base,{recursive:true,force:true});});
  for(const folder of ['src','tools','test'])fs.mkdirSync(path.join(root,folder),{recursive:true});
  for(const file of ['source-discovery.cts','check-syntax.cts','run-tests.cts'])fs.copyFileSync(path.join(__dirname,'../tools',file),path.join(root,'tools',file));
  const write=(file,text='module.exports=true;')=>{const target=path.join(root,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,text);};
  // Each CLI fixture starts a new runner, not a child in this test's reporter protocol.
  const env={...process.env};delete env.NODE_TEST_CONTEXT;
  const run=(file,...args)=>spawnSync(process.execPath,[path.join(root,'tools',file),...args],{cwd:root,env,encoding:'utf8',windowsHide:true,timeout:20000,maxBuffer:4*1024*1024});
  return {base,root,write,run};
}
test('discovery is recursive and stable, excluding dependencies, outputs, fixtures and junctions',t=>{
  const f=fixture(t);f.write('src/z/deep.cjs');f.write('src/a.js');f.write('src/m.mjs');
  for(const folder of ['node_modules','dist','output','qa','.venv','history','art-runtime'])f.write('src/'+folder+'/bad.cjs','const =');
  f.write('test/nested/live.test.cjs');f.write('test/fixtures/never.test.cjs','throw Error("fixture must not execute");');
  const outside=path.join(f.base,'outside');fs.mkdirSync(outside);fs.writeFileSync(path.join(outside,'bad.cjs'),'const =');
  fs.symlinkSync(outside,path.join(f.root,'src','linked'),process.platform==='win32'?'junction':'dir');
  const report=discover(f.root,{roots:['test','src'],match:file=>/\.(?:js|cjs|mjs)$/.test(file),exclude:['fixtures']});
  assert.deepEqual(report.files,['src/a.js','src/m.mjs','src/z/deep.cjs','test/nested/live.test.cjs']);
  assert.ok(report.skipped.some(row=>row.path==='src/linked'&&row.reason==='link'));
  assert.deepEqual(discover(f.root,{roots:['src','test'],match:file=>/\.(?:js|cjs|mjs)$/.test(file),exclude:['fixtures']}),report);
  assert.throws(()=>discover(f.root,{roots:['../outside'],match:()=>true}),/Unsupported/);
  assert.throws(()=>discover(f.base,{roots:['src'],match:()=>true}),/ENOENT/);
});
test('syntax CLI lists nested files and propagates a nested syntax error without scanning excluded outputs',t=>{
  const f=fixture(t);f.write('src/nested/good.mjs','export const value=1;');f.write('tools/output/ignored.cjs','const =');
  f.write('tools/runtime-sources.json',JSON.stringify({'dist/runtime/live.cjs':'src/runtime/live.cts'}));
  f.write('dist/runtime/live.cjs');f.write('dist/runtime/unlisted.cjs','const =');
  const list=f.run('check-syntax.cts','--list');assert.equal(list.status,0,list.stderr);
  const files=JSON.parse(list.stdout).files;assert.ok(files.includes('src/nested/good.mjs'));assert.ok(files.includes('dist/runtime/live.cjs'));
  const pass=f.run('check-syntax.cts');assert.equal(pass.status,0,pass.stderr);
  f.write('src/nested/bad.cjs','const =');const fail=f.run('check-syntax.cts');assert.equal(fail.status,1);assert.match(fail.stderr,/src\/nested\/bad\.cjs/);
});
test('test CLI executes direct and nested tests, rejects fixture selection and propagates nested failures',t=>{
  const f=fixture(t),passing='require("node:test").test("fixture",()=>{});';f.write('test/direct.test.cjs',passing);f.write('test/nested/pass.test.cjs',passing);f.write('test/nested/typed.test.cts','const value: number = 1; require("node:test").test("typed fixture",()=>require("node:assert/strict").equal(value,1));');
  f.write('test/fixtures/ignored.test.cjs','throw Error("fixture must not execute");');f.write('test/qa/ignored.test.cjs','throw Error("history must not execute");');
  const list=f.run('run-tests.cts','--list');assert.equal(list.status,0,list.stderr);assert.deepEqual(JSON.parse(list.stdout).files,['test/direct.test.cjs','test/nested/pass.test.cjs','test/nested/typed.test.cts']);
  const pass=f.run('run-tests.cts','--test-reporter=tap');assert.equal(pass.status,0,pass.stderr);assert.match(pass.stdout,/# tests 3/);
  const targeted=f.run('run-tests.cts','--test-reporter=tap','test/nested/pass.test.cjs');assert.equal(targeted.status,0,targeted.stderr);assert.match(targeted.stdout,/# tests 1/);
  const typed=f.run('run-tests.cts','--test-reporter=tap','test/nested/typed.test.cts');assert.equal(typed.status,0,typed.stderr);assert.match(typed.stdout,/# tests 1/);
  assert.equal(f.run('run-tests.cts','test/fixtures/ignored.test.cjs').status,1);
  assert.equal(f.run('run-tests.cts','../outside.test.cjs').status,1);
  f.write('test/nested/failing.test.cjs','require("node:test").test("failure",()=>{require("node:assert/strict").fail("expected fixture failure");});');
  const fail=f.run('run-tests.cts','--test-reporter=tap');assert.equal(fail.status,1);assert.match(fail.stdout,/# fail 1/);
});
test('project discovery retains every test and source from the original direct-directory entrypoints',()=>{
  const root=path.resolve(__dirname,'..'),tests=discover(root,{roots:['test'],match:file=>file.endsWith('.test.cjs'),exclude:['fixtures','__fixtures__']});
  for(const entry of fs.readdirSync(path.join(root,'test'),{withFileTypes:true}))if(entry.isFile()&&entry.name.endsWith('.test.cjs'))assert.ok(tests.files.includes('test/'+entry.name));
  const sources=discover(root,{roots:['src','tools'],match:file=>/\.(?:js|cjs|mjs)$/.test(file)});
  for(const folder of ['src','tools'])for(const entry of fs.readdirSync(path.join(root,folder),{withFileTypes:true}))if(entry.isFile()&&/\.(?:js|cjs|mjs)$/.test(entry.name))assert.ok(sources.files.includes(folder+'/'+entry.name));
});
