'use strict';
const C=require('./package-contract.cjs');
const MAX_INTERVAL=86400000;
function validTime(value){return Number.isSafeInteger(value)&&value>=0;}
function validate(row){
 C.need(row&&typeof row==='object'&&!Array.isArray(row)&&['intervalMs,nextDue','intervalMs,nextDue,retry'].includes(Object.keys(row).sort().join(','))&&Number.isInteger(row.intervalMs)&&row.intervalMs>=60000&&row.intervalMs<=MAX_INTERVAL&&validTime(row.nextDue),'pkg-task-schedule-damaged');
 if(row.retry)C.need(Object.keys(row.retry).sort().join(',')==='attempt,due,runId'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(row.retry.runId)&&Number.isInteger(row.retry.attempt)&&row.retry.attempt>=2&&row.retry.attempt<=4&&validTime(row.retry.due),'pkg-task-schedule-damaged');
 else C.need(row.retry===undefined,'pkg-task-schedule-damaged');
 return row;
}
function next(now,intervalMs){
 C.need(validTime(now)&&Number.isInteger(intervalMs)&&intervalMs>=60000&&intervalMs<=MAX_INTERVAL&&Number.isSafeInteger(now+intervalMs),'pkg-task-schedule-clock');
 return {intervalMs,nextDue:now+intervalMs};
}
function delay(row,now){validate(row);C.need(validTime(now),'pkg-task-schedule-clock');return Math.max(0,Math.min((row.retry?row.retry.due:row.nextDue)-now,row.intervalMs));}
function claim(row,now,save){
 validate(row);C.need(validTime(now)&&typeof save==='function','pkg-task-schedule-clock');
 C.need(row.retry===undefined,'pkg-task-schedule-damaged');if(now<row.nextDue)return false;
 // Persist the next deadline before dispatch; an interrupted dispatch is not replayed.
 save(next(now,row.intervalMs));return true;
}
function claimRetry(row,now,save){validate(row);C.need(row.retry&&validTime(now)&&typeof save==='function','pkg-task-schedule-clock');if(now<row.retry.due)return null;const input={runId:row.retry.runId,attempt:row.retry.attempt};save({intervalMs:row.intervalMs,nextDue:row.nextDue});return input;}
function retry(row,input,now,policy){validate(row);C.need(!row.retry&&validTime(now)&&input&&policy&&Number.isInteger(input.attempt)&&input.attempt>=1&&input.attempt<policy.maxAttempts&&Number.isSafeInteger(now+policy.delayMs),'pkg-task-schedule-clock');const result={...row,retry:{runId:input.runId,attempt:input.attempt+1,due:now+policy.delayMs}};validate(result);return result;}
module.exports={validate,next,delay,claim,claimRetry,retry};
