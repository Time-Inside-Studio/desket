// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),L=require('./expression-labels.js');
// Disable only the authoring entry later; saved names remain active everywhere else.
const EDITOR_ENABLED=true;
class ExpressionLabelStore{
  constructor(root,manifest){
    this.file=path.join(root,'expression-labels.json');this.manifest=manifest;this.data={version:1,presets:{},eyes:{},mouths:{}};this.error='';
    try{if(fs.existsSync(this.file)){if(fs.statSync(this.file).size>128*1024)throw Error('size');this.data=this.validate(JSON.parse(fs.readFileSync(this.file,'utf8')));}}
    catch{this.error='表情名称文件无法读取，原文件已保留，暂不覆盖保存。';}
  }
  validate(raw){
    if(raw?.version!==1)throw Error('表情名称格式无效。');
    const result={version:1};
    for(const kind of ['presets','eyes','mouths']){
      const values=raw[kind],known=L.defaults(this.manifest,kind);
      if(!values||Array.isArray(values)||typeof values!=='object')throw Error('表情名称格式无效。');
      result[kind]={};for(const [id,name] of Object.entries(values)){
        if(!Object.hasOwn(known,id)||typeof name!=='string'||!name.trim()||name.trim().length>80||/[\x00-\x1f\x7f]/.test(name))throw Error('名称须为 1–80 个字符，且只能修改现有表情。');
        result[kind][id]=name.trim();
      }
    }
    return result;
  }
  save({kind,id,name}={}){
    if(this.error)throw Error(this.error);
    if(!['presets','eyes','mouths'].includes(kind)||!Object.hasOwn(L.defaults(this.manifest,kind),id)||typeof name!=='string')throw Error('表情名称参数无效。');
    const next=structuredClone(this.data);if(name==='')delete next[kind][id];else next[kind][id]=name;
    const valid=this.validate(next);fs.mkdirSync(path.dirname(this.file),{recursive:true});
    fs.writeFileSync(this.file+'.tmp',JSON.stringify(valid,null,2));fs.renameSync(this.file+'.tmp',this.file);this.data=valid;return structuredClone(valid);
  }
}
module.exports={ExpressionLabelStore,EDITOR_ENABLED};
