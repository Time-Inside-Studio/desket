// @ts-nocheck — Graph summaries are projected without editing stored graph data.
const {test}=require('node:test'),assert=require('node:assert/strict');

test('graph coverage and warnings translate while preserving counts and authored names',async()=>{
  const {localizedGraphNotice}=await import('../src/renderer/shared/graph-display.mts');
  const {createI18n}=require('./flat-i18n-helper.cts'),i18n=await createI18n(['graph']);
  const text=language=>i18n.getFixedT(language);
  const original='原作资料仍待语义与条件核对。 已显示基础关系；另有3条原作关系说明及2条本地关系、5项资料因剧透隐藏。';
  const english=localizedGraphNotice(original,text('en'));
  assert.match(english,/3 source relationships, 2 local relationships and 5 details/);
  assert.match(localizedGraphNotice(original,text('zh-TW')),/3 條原作關係說明、2 條本機關係及 5 項資料/);
  const name='作者原名 {{count}}',warning=name+'：事实入口无法读取，显示包内兼容资料。';
  assert.equal(localizedGraphNotice(warning,text('en')),name+': the facts entry could not be read; compatible package data is displayed.');
  assert.equal(localizedGraphNotice('包作者自己的未知警告',text('en')),'包作者自己的未知警告');
  assert.equal(original,'原作资料仍待语义与条件核对。 已显示基础关系；另有3条原作关系说明及2条本地关系、5项资料因剧透隐藏。');
});
