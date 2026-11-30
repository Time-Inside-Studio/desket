'use strict';
const crypto=require('node:crypto');
const C=require('./package-contract.cjs');
const {targetPattern}=require('./package-plugin-scopes.cjs');
const format='pet-plugin-data-backup',keyPattern=/^[a-zA-Z0-9_.-]{1,100}$/,idPattern=/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/,hashPattern=/^[a-f0-9]{64}$/;
const allowedKey=key=>typeof key==='string'&&keyPattern.test(key)&&!['__proto__','prototype','constructor'].includes(key);
function need(ok,message){if(!ok)throw Error(message);}
function fields(value,expected){need(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===expected.length&&expected.every(k=>Object.hasOwn(value,k)),'备份字段无效');}
function digest(value){return crypto.createHash('sha256').update(C.bytes(value)).digest('hex');}
function entries(rows,maxValue=8192){
 need(Array.isArray(rows)&&rows.length<=128,'插件条目无效');const keys=new Set();
 for(const row of rows){need(Array.isArray(row)&&row.length===2&&allowedKey(row[0])&&!keys.has(row[0]),'插件条目无效');keys.add(row[0]);const raw=JSON.stringify(row[1]);need(typeof raw==='string'&&Buffer.byteLength(raw)<=maxValue,'插件值无效');}
}
function schedules(rows){
 need(Array.isArray(rows)&&rows.length<=8,'插件任务计划无效');const seen=new Set(),S=require('./package-task-schedule.cjs');
 for(const row of rows){need(row&&typeof row==='object'&&!Array.isArray(row)&&['contentHash,id,intervalMs,nextDue','contentHash,id,intervalMs,nextDue,retry'].includes(Object.keys(row).sort().join(','))&&typeof row.id==='string'&&row.id.length<=100&&idPattern.test(row.id)&&!seen.has(row.id)&&typeof row.contentHash==='string'&&hashPattern.test(row.contentHash),'插件任务计划无效');seen.add(row.id);S.validate({intervalMs:row.intervalMs,nextDue:row.nextDue,...(row.retry===undefined?{}:{retry:row.retry})});}
}
function data(input){
 const value=structuredClone(input),keys=Object.keys(value||{});need(keys.every(k=>['format','version','dataVersion','entries','settings','scopedEntries','taskSchedules'].includes(k))&&value?.format==='pet-package-manager-plugin-data'&&value.version===1&&Number.isSafeInteger(value.dataVersion)&&value.dataVersion>=0&&value.settings&&typeof value.settings==='object'&&!Array.isArray(value.settings),'插件数据无效');entries(value.entries,128*1024);if(value.taskSchedules!==undefined)schedules(value.taskSchedules);
 const targets=new Set();if(value.scopedEntries!==undefined){need(Array.isArray(value.scopedEntries)&&value.scopedEntries.length<=256,'插件范围无效');for(const row of value.scopedEntries){need(Array.isArray(row)&&row.length===2&&typeof row[0]==='string'&&targetPattern.test(row[0])&&!row[0].startsWith('world:')&&!targets.has(row[0]),'插件范围无效');targets.add(row[0]);entries(row[1]);}}
 need(C.bytes(value).length<=128*1024,'插件数据超过配额');return value;
}
function record(item){
 fields(item,['packageId','publisherId','contentHash','data']);need(typeof item.packageId==='string'&&item.packageId.length<=100&&idPattern.test(item.packageId)&&typeof item.publisherId==='string'&&item.publisherId.length<=100&&idPattern.test(item.publisherId)&&hashPattern.test(item.contentHash),'插件身份无效');return {...item,data:data(item.data)};
}
function create(records){
 need(Array.isArray(records)&&records.length<=128,'插件数量无效');const seen=new Set(),items=records.map(record);
 for(const item of items){need(!seen.has(item.packageId),'插件身份重复');seen.add(item.packageId);}
 items.sort((a,b)=>a.packageId<b.packageId?-1:a.packageId>b.packageId?1:0);const body={format,version:items.some(item=>Object.hasOwn(item.data,'taskSchedules'))?2:1,items};return {...body,sha256:digest(body)};
}
function verify(value){fields(value,['format','version','items','sha256']);need(value.format===format&&[1,2].includes(value.version)&&typeof value.sha256==='string'&&hashPattern.test(value.sha256),'备份版本无效');const result=create(value.items);need(result.version===value.version&&result.sha256===value.sha256,'备份摘要不匹配');return result;}
function restoreData(archive,packageId){const item=verify(archive).items.find(r=>r.packageId===packageId);need(item,'备份中没有插件');const data=structuredClone(item.data),resetTaskSchedules=Object.hasOwn(data,'taskSchedules');delete data.taskSchedules;return {data,resetTaskSchedules};}
function plan(archive,installed,{profileIds=[],characterIds=[]}={}){
 const checked=verify(archive);need(Array.isArray(installed)&&Array.isArray(profileIds)&&new Set(profileIds).size===profileIds.length&&Array.isArray(characterIds)&&new Set(characterIds).size===characterIds.length,'恢复上下文无效');
 const seen=new Set();for(const item of installed){fields(item,['packageId','publisherId','contentHash','hasData','active','readMin','readMax']);need(idPattern.test(item.packageId)&&idPattern.test(item.publisherId)&&hashPattern.test(item.contentHash)&&typeof item.hasData==='boolean'&&typeof item.active==='boolean'&&Number.isSafeInteger(item.readMin)&&item.readMin>=0&&Number.isSafeInteger(item.readMax)&&item.readMax>=item.readMin&&!seen.has(item.packageId),'安装状态无效');seen.add(item.packageId);}
 return checked.items.map(item=>{const current=installed.find(r=>r.packageId===item.packageId),profiles=(item.data.scopedEntries||[]).filter(r=>r[0].startsWith('profile:')).map(r=>r[0].slice(8)),characters=(item.data.scopedEntries||[]).filter(r=>r[0].startsWith('character:')).map(r=>r[0].slice(10));let reason='ready';
  if(!current)reason='missing-package';else if(current.publisherId!==item.publisherId||current.contentHash!==item.contentHash)reason='package-mismatch';else if(item.data.dataVersion<current.readMin||item.data.dataVersion>current.readMax)reason='data-incompatible';else if(current.active)reason='active';else if(current.hasData)reason='existing-data';else if(profiles.some(id=>!profileIds.includes(id)))reason='missing-profile';else if(characters.some(id=>!characterIds.includes(id)))reason='missing-character';
  return {packageId:item.packageId,reason};
 });
}
module.exports={create,verify,plan,restoreData};
