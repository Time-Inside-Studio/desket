// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {createLibraryHandles}=require('../../dist/runtime/platform/library-service.cjs');
test('host library handles remain usable without a resource provider and resolve fresh instances',()=>{
  let provider=null;const {library,content}=createLibraryHandles(()=>provider);
  assert.deepEqual(library.view().items,[]);assert.equal(content.view().disabled,true);assert.throws(()=>library.resolve('test.role','bundled'),/插件/);
  provider={library:{value:1,view(){return {items:[this.value]};},resolve:()=> 'first'},content:{view:()=>({items:['media']})}};
  assert.deepEqual(library.view().items,[1]);assert.equal(library.resolve(),'first');assert.deepEqual(content.view().items,['media']);
  provider=null;assert.deepEqual(library.view().items,[]);assert.equal(content.view().disabled,true);
  provider={library:{view:()=>({items:['second']})},content:{}};assert.deepEqual(library.view().items,['second']);
});
