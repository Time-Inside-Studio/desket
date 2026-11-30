// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const About=require('../dist/runtime/about.cjs'),pkg=require('../package.json'),release=require('../assets/release.json');
test('about information uses shipped versions and includes every direct runtime dependency with its license',()=>{
  const info=About.info({version:'test-version',versions:{electron:'42.0.0',chrome:'148.0.0',node:'24.0.0'},platform:'win32',arch:'x64'});
  assert.equal(info.version,'test-version');assert.equal(info.build,release.build);assert.equal(info.date,release.date);
  assert.equal(info.platform,'Windows');assert.equal(info.arch,'x64');assert.equal(info.maker,'项目作者（b站同名）');
  assert.equal(info.components.find(c=>c.id==='electron').version,'42.0.0');
  assert.equal(info.components.find(c=>c.id==='chromium').version,'148.0.0');
  assert.equal(info.components.find(c=>c.id==='node').version,'24.0.0');
  assert.equal(new Set(info.components.map(c=>c.id)).size,info.components.length);
  assert.deepEqual(About.DEPENDENCIES.map(([id])=>id).filter(id=>id!=='js-binary-schema-parser').sort(),Object.keys(pkg.dependencies).sort());
  assert.equal(info.components.find(c=>c.id==='gifuct-js').license,'MIT');assert.ok(info.components.find(c=>c.id==='js-binary-schema-parser').notice);
  for(const id of Object.keys(pkg.dependencies)){
    const metadata=JSON.parse(fs.readFileSync(path.join(__dirname,'../node_modules',id,'package.json'),'utf8'));
    const component=info.components.find(c=>c.id===id);assert.equal(component.version,metadata.version);assert.equal(component.license,metadata.license);
  }
  for(const component of info.components){assert.ok(component.notice.trim(),component.id);assert.match(component.source,/^https:\/\//);}
  const napcat=info.components.find(c=>c.id==='napcat');
  assert.equal(napcat.version,require('../dist/runtime/napcat-bundle.cjs').VERSION);
  assert.equal(napcat.notice,fs.readFileSync(path.join(__dirname,'../assets/installers/NapCat-LICENSE.txt'),'utf8').trim());
  assert.equal(About.info().version,pkg.version);
});
