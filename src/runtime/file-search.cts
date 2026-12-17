'use strict';

const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const fs=require('node:fs/promises');
const path=require('node:path').win32;
const run=promisify(execFile);
const limit=40;

const isLocal=file=>/^[a-z]:\\/i.test(file);
const escapeRegex=text=>text.replace(/\\/g,'\\x5c').replace(/"/g,'\\x22').replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

function includesFile(directory,file){
  const relative=path.relative(directory,file);
  return relative!=='' && relative!=='..' && !relative.startsWith('..\\') && !path.isAbsolute(relative);
}

function buildArgs(keyword,directory){
  const term=keyword.trim();
  if(!term || term.length>120 || /[\x00-\x1f]/.test(term)) throw new Error('请输入 1–120 字的文件名关键词。');
  const literal=escapeRegex(term);
  const args=['-cp','65001','-full-path-and-name','-n',String(limit+1),'/a-d'];
  if(!directory) return [...args,'-regex',`(?:${literal})`];
  const prefix=escapeRegex(directory.endsWith('\\')?directory:`${directory}\\`);
  const segment=String.raw`[^\x5c]`;
  return [...args,'-match-path','-regex',`^${prefix}(?:${segment}+\\x5c)*${segment}*${literal}${segment}*$`];
}

async function availableFile(file,directory){
  if(!isLocal(file) || (directory && !includesFile(directory,file))) return false;
  try{
    const target=await fs.realpath(file);
    return isLocal(target) && (!directory || includesFile(directory,target)) && (await fs.stat(target)).isFile();
  }catch{return false;}
}

async function searchFiles(executable,keyword,directory,{signal,execute=run}: { signal?: AbortSignal; execute?: typeof run } = {}){
  const args=buildArgs(keyword,directory);
  let stdout;
  try{
    ({stdout}=await execute(executable,args,{encoding:'utf8',windowsHide:true,timeout:3500,maxBuffer:1024*1024,signal}));
  }catch(error){
    if(error.code===8) throw new Error('未连接到 Everything。请打开 Everything 桌面程序后重试。');
    if(error.code==='ENOENT') throw new Error('找不到 es.exe，请重新选择。');
    if(error.killed) throw new Error('搜索超时，请缩小搜索范围再试。');
    throw new Error('Everything 查询失败。请确认选中了新版官方 es.exe，并检查 Everything 是否正在运行。');
  }
  const candidates=[...new Set(stdout.split(/\r?\n/).filter(Boolean))].slice(0,limit+1);
  const found=await Promise.all(candidates.map(async file=>await availableFile(file,directory)?file:null));
  return {files:found.filter(Boolean).slice(0,limit),limited:candidates.length>limit};
}

module.exports={availableFile,buildArgs,includesFile,isLocal,searchFiles};
