'use strict';
// The speech window reads sentences in sequence, so a single fixed 20-second
// watchdog can expire while a valid long model reply is still being rendered.
const {split}=require('../sentence-output.js');
const graphemes=new Intl.Segmenter('zh-CN',{granularity:'grapheme'});
function receiptTimeout(text){
 const value=String(text??''),pages=split(value),parts=pages.length?pages:[{text:value}];
 const allowance=parts.reduce((sum,p)=>sum+4200+220*[...graphemes.segment(p.text)].length,15000);
 // Keep a finite fail-safe; the enclosing chat session has its own deadline.
 return Math.max(20000,Math.min(600000,allowance));
}
module.exports={receiptTimeout};
