// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {resolve}=require('../dist/runtime/persona-defaults.cjs');
const id='test.role',persona={defaultPersona:'new default',legacyPersona:'legacy default',previousDefaultPersonas:['old default']};
test('resource update replaces an unchanged tracked default',()=>{
  const result=resolve({ai:{persona:'old default'},personaSource:{characterId:id,value:'old default'}},id,persona);
  assert.equal(result.value,'new default');assert.deepEqual(result.source,{characterId:id,value:'new default'});
});
test('custom persona and blank custom persona survive resource updates',()=>{
  for(const value of ['my own persona',''])assert.equal(resolve({ai:{persona:value},personaSource:{characterId:id,value:'old default'}},id,persona).value,value);
});
test('tracked custom persona equal to a historical default is preserved',()=>{
  assert.equal(resolve({ai:{persona:'legacy default'},personaSource:{characterId:id,value:'old default'}},id,persona).value,'legacy default');
});
test('old saves adopt new defaults only when their original default is known',()=>{
  for(const value of ['old default','legacy default','new default'])assert.equal(resolve({ai:{persona:value}},id,persona).value,'new default');
  assert.equal(resolve({ai:{persona:'unknown historical or custom text'}},id,persona).value,'unknown historical or custom text');
});
test('new saves use current default and trimming does not create an override',()=>{
  assert.equal(resolve({},id,persona).value,'new default');
  assert.equal(resolve({ai:{persona:' old default \n'},personaSource:{characterId:id,value:'old default'}},id,persona).value,'new default');
});
test('another role baseline never authorizes replacing personal text',()=>{
  assert.equal(resolve({ai:{persona:'other role default'},personaSource:{characterId:'test.other',value:'other role default'}},id,persona).value,'other role default');
});
test('switching to an older package restores its default while retaining later custom text',()=>{
  const upgraded=resolve({ai:{persona:'old default'},personaSource:{characterId:id,value:'old default'}},id,persona);
  const old={defaultPersona:'old default',legacyPersona:'legacy default'};
  assert.equal(resolve({ai:{persona:upgraded.value},personaSource:upgraded.source},id,old).value,'old default');
  assert.equal(resolve({ai:{persona:'custom after update'},personaSource:upgraded.source},id,old).value,'custom after update');
});
