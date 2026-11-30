'use strict';
const fs=require('node:fs');

function acquire(file,{label='档案身份'}={}){
 const fd=fs.openSync(file,'wx');let closed=false;
 function verify(){
  if(closed)throw Error(label+'锁已释放');
  const held=fs.fstatSync(fd,{bigint:true}),current=fs.lstatSync(file,{bigint:true});
  if(!held.isFile()||!current.isFile()||current.isSymbolicLink()||held.nlink!==1n||current.nlink!==1n||
     !held.ino||held.dev!==current.dev||held.ino!==current.ino)throw Error(label+'锁已变化，请保留资料并检查后重试');
 }
 function release(){
  if(closed)return;
  let valid=false;
  try{verify();valid=true;}finally{closed=true;fs.closeSync(fd);}
  if(valid)fs.unlinkSync(file);
 }
 release.verify=verify;return release;
}
module.exports={acquire};
