const MAX_TEXT=2000,MAX_RECORD=40000;
const warning='[长度提示] 本次回复超过 2000 字，已截取前段，内容尚未完整展示；可要求示例角色接着解释。本次没有自动重试。';
function diagnostic(full,text){return {generatedChars:full.length,returnedChars:text.length,truncated:full.length>text.length};}
function truncate(text,limit=MAX_TEXT){if(text.length<=limit)return text;let end=0;for(const part of new Intl.Segmenter('zh-CN',{granularity:'grapheme'}).segment(text)){if(part.index+part.segment.length>limit)break;end=part.index+part.segment.length;}return text.slice(0,end);}
module.exports={MAX_TEXT,MAX_RECORD,warning,diagnostic,truncate};
