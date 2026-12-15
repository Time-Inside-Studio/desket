// @ts-nocheck — Test doubles implement the native window contract.
const test=require('node:test'),assert=require('node:assert/strict');
const {createRoleWindowVisibility}=require('../dist/runtime/role-window-visibility.cjs');

function window(visible,minimized=false){
  return {visible,minimized,destroyed:false,isVisible(){return this.visible;},isMinimized(){return this.minimized;},isDestroyed(){return this.destroyed;},hide(){this.visible=false;},showInactive(){this.visible=true;this.minimized=false;},minimize(){this.minimized=true;}};
}

test('a visibility batch restores only the original surviving windows',()=>{
  const visibility=createRoleWindowVisibility(),pet=window(true),chat=window(true,true),hidden=window(false),closed=window(true);
  visibility.hide([pet,chat,hidden,closed]);visibility.hide([pet,chat,hidden,closed]);
  assert.equal(pet.visible,false);assert.equal(chat.visible,false);closed.destroyed=true;
  visibility.restore();
  assert.equal(pet.visible,true);assert.equal(chat.visible,true);assert.equal(chat.minimized,true);assert.equal(hidden.visible,false);assert.equal(closed.visible,false);
  assert.equal(visibility.active(),false);
});

test('a new role can defer its first display until the batch is restored',()=>{
  const visibility=createRoleWindowVisibility(),pet=window(false);
  visibility.hide([pet]);visibility.deferShow(pet);assert.equal(pet.visible,false);
  visibility.restore();assert.equal(pet.visible,true);
});

test('a transient window that finished while hidden stays closed on restore',()=>{
  let wanted=true;const pet=window(true),speech=window(true);
  const visibility=createRoleWindowVisibility({restoreAllowed:value=>value!==speech||wanted});
  visibility.hide([pet,speech]);wanted=false;visibility.restore();
  assert.equal(pet.visible,true);assert.equal(speech.visible,false);
});

test('one failed window restoration does not prevent other windows from returning',()=>{
  const visibility=createRoleWindowVisibility(),first=window(true),second=window(true);
  visibility.hide([first,second]);first.showInactive=()=>{throw Error('closed');};
  assert.equal(visibility.restore().length,1);assert.equal(second.visible,true);
});

test('one failed window hide does not leave the other windows visible',()=>{
  const visibility=createRoleWindowVisibility(),first=window(true),second=window(true);
  first.hide=()=>{throw Error('unavailable');};
  assert.equal(visibility.hide([first,second]).length,1);assert.equal(second.visible,false);
  assert.equal(visibility.restore().length,0);assert.equal(second.visible,true);
});

test('a window destroyed while checking restore permission does not block other windows',()=>{
  const first=window(true),second=window(true),visibility=createRoleWindowVisibility({restoreAllowed:value=>{if(value===first)throw Error('destroyed');return true;}});
  visibility.hide([first,second]);assert.equal(visibility.restore().length,1);assert.equal(second.visible,true);
});
