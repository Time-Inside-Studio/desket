// @ts-nocheck — The collection editor exposes a render model to the settings form.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
test('collection labels translate without changing source text or an editing draft',async()=>{
  const window={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../dist/runtime/collection-worldbook-panel.js'),'utf8'),{window,structuredClone,crypto:require('node:crypto').webcrypto});
  const title='作者条目 {{name}} $&',row={id:'entry',title,content:'原始正文',scope:'原始范围',tier:'core',keywords:[],priority:0,spoiler:false,sourceCount:1,origin:'package',disabled:true,conflict:false};
  const initial={rows:[row],workspace:{displayName:'作品',enabled:true,spoilers:false},revision:1,baseVersion:'v1'},field=(id,spec,value,extra={})=>({type:'field',id,label:spec.label,value,...extra}),note=(text,options={})=>({type:'note',text,...options}),dynamicNote=(format,options={})=>note('',{...options,format}),group=(kind,blocks,options={})=>({type:'group',kind,blocks,...options}),button=(label,run,options={})=>({type:'action',label,run,...options});
  const editor=window.CollectionWorldbookPanel.create({initial,field,note,dynamicNote,group,button,call:async()=>({sourceType:'package',sources:[{title:'作者来源',text:'来源正文'}]}),run:fn=>fn(),ask:async()=>true,status(){},identity:()=>({}),refresh:async()=>{},dirty:()=>false,publish(){},resetPreview(){}});
  const list=editor.view.blocks.find(block=>block.id==='collection-book-list'),fields=editor.view.blocks.find(block=>block.id==='collection-book-editor').blocks,titleField=fields.find(block=>block.id==='collection-entry-title');
  const {createI18n}=require('../flat-i18n-helper.cts'),i18n=await createI18n(['settings']);
  const text=language=>i18n.getFixedT(language);
  assert.match(list.formatOption('entry','',text('en')),/^\[Disabled\]/);assert.match(list.formatOption('entry','',text('en')),/Package author data/);assert.ok(list.formatOption('entry','',text('en')).includes(title));titleField.value='未保存的作者修改';
  const actions=editor.view.blocks.find(block=>block.id==='collection-book-editor').blocks.find(block=>block.kind==='actions');await actions.blocks.at(-1).run();
  const sources=editor.view.blocks.find(block=>block.pre);assert.match(sources.format(text('en')),/作者来源\n来源正文/);assert.match(sources.format(text('en')),/package author/);assert.match(sources.format(text('zh-TW')),/資源包作者/);
  assert.ok(list.formatOption('entry','',text('zh-TW')).includes(title));assert.equal(titleField.value,'未保存的作者修改');const patch=editor.read();assert.equal(patch.actions[0].value.entry.title,'未保存的作者修改');assert.equal(initial.rows[0].title,title);assert.equal(initial.rows[0].content,'原始正文');
});
