// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const T=require('../dist/runtime/touch-dialogue.cjs');

test('legacy affection scores no longer change the fixed cohabiting relationship',()=>{
 const prompts=[0,24,25,50,75,100].map(affection=>T.buildPrompt({part:'head',affection}));
 assert.equal(new Set(prompts).size,1);assert.match(prompts[0],/已毕业.*已见过主角母亲.*已开始同居/);
 assert.doesNotMatch(prompts[0],/好感|关系档位/);assert.equal(T.affectionTier,undefined);
});

test('every shared part and outfit builds canonical bounded touch context',()=>{
  const outfits=Object.keys(require('../dist/runtime/composition.js').outfitNames);
  for(const part of Object.keys(T.labels))for(const outfit of outfits)for(const pose of ['standing','sitting']){
    const prompt=T.buildPrompt({part,affection:50,pose,outfit,helmet:outfit==='work',count:2,scene:'home',fallback:'本地'});
    assert.ok(prompt.includes(`部位：${T.labels[part]}（${part}）`));
    assert.ok(prompt.includes(`衣装：${outfit}`));assert.ok(prompt.includes(`姿态：${pose}`));
  }
  assert.equal(T.canonicalTouch('head'),'crown');assert.throws(()=>T.canonicalTouch('unknown'),/未知/);
});

test('touch normalization only validates text and caps length, without content rewriting',()=>{
  for(const text of ['不要碰。','成人 敏感词 <script>alert(1)</script>','{"answer":"保留 JSON 原文"}','分析：也不按语义删除。'])assert.equal(T.normalizeResponse(text),text);
  for(const invalid of [null,undefined,12,{},[],false,'','\n '])assert.throws(()=>T.normalizeResponse(invalid));
  assert.equal(T.normalizeResponse('长'.repeat(2001)),'长'.repeat(2000));
});

test('touch prompt includes canonical part and relationship context without semantic filtering',()=>{
  const prompt=T.buildPrompt({part:'head',affection:75,pose:'standing',outfit:'work',helmet:true,count:2,scene:'work',fallback:'本地回应'});
  assert.match(prompt,/部位：头顶（crown）/);
  assert.match(prompt,/关系：恋人 · 同居中/);
  assert.match(prompt,/安全帽：戴着/);
  assert.match(prompt,/本地回退回应：本地回应/);
  assert.equal(T.normalizeResponse('任何原文都保留。'), '任何原文都保留。');
  assert.throws(()=>T.normalizeResponse('   '),/有效的触摸回应/);
});
