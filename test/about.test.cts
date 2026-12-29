const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const About=require('../dist/runtime/about.cjs'),pkg=require('../package.json'),release=require('../assets/release.json');
test('about information uses shipped versions and includes every direct runtime dependency with its license',()=>{
  const info=About.info({version:'test-version',versions:{bun:'1.4.4',node:'24.0.0'},platform:'win32',arch:'x64'});
  assert.equal(info.version,'test-version');assert.equal(info.build,release.build);assert.equal(info.date,release.date);
  assert.equal(info.platform,'Windows');assert.equal(info.arch,'x64');assert.equal(info.maker,'项目作者（b站同名）');
  assert.equal(info.components.find(c=>c.id==='mygo').version,'0.9.2');
  assert.equal(info.components.find(c=>c.id==='bun').version,'1.4.4');
  assert.match(info.components.find(c=>c.id==='bun').notice,/bun-v1\.4\.4\/LICENSE\.md/);
  assert.match(info.components.find(c=>c.id==='mygo').notice,/Copyright \(c\) 2026 MyGo contributors/);
  assert.equal(new Set(info.components.map(c=>c.id)).size,info.components.length);
  // The QR renderer ships in the frontend bundle, and gifuct-js bundles its binary parser.
  const shipped = [...Object.keys(pkg.dependencies), 'qrcode.react', 'js-binary-schema-parser'];
  assert.deepEqual(About.DEPENDENCIES.map(([id])=>id).sort(),shipped.sort());
  assert.equal(info.components.find(c=>c.id==='gifuct-js').license,'MIT');assert.ok(info.components.find(c=>c.id==='js-binary-schema-parser').notice);
  for(const id of shipped){
    const metadata=JSON.parse(fs.readFileSync(path.join(__dirname,'../node_modules',id,'package.json'),'utf8'));
    const component=info.components.find(c=>c.id===id);assert.equal(component.version,metadata.version);assert.equal(component.license,metadata.license);
  }
  for(const component of info.components){assert.ok(component.notice.trim(),component.id);assert.match(component.source,/^https:\/\//);}
  assert.equal(About.info().version,pkg.version);
});
