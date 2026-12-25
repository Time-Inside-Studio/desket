function day(time){return new Date(time+8*3600000).toISOString().slice(0,10);}
function record(items,row){
  if(!['dialogue','presentation','memory','touch-library','probe'].includes(row.role)||row.countedUsage)return;
  row.countedUsage=true;
  if(Array.isArray(row.diagnostic?.routing?.attempts)&&row.diagnostic.routing.attempts.length){for(const attempt of row.diagnostic.routing.attempts)record(items,{time:row.time,role:row.role,model:attempt.model,service:attempt.service,status:attempt.status,diagnostic:{usage:attempt.usage}});return;}
  const date=day(row.time),model=String(row.model||'unknown').slice(0,500),service=String(row.service||'').slice(0,500);
  let item=items.find(x=>x.day===date&&x.role===row.role&&x.model===model&&x.service===service);
  if(!item){item={day:date,role:row.role,model,service,calls:0,failed:0,cancelled:0,input:0,output:0,unknown:0};items.push(item);}
  item.calls++;if(row.status==='cancelled')item.cancelled++;else if(row.status!=='success')item.failed++;
  const usage=row.diagnostic?.usage,input=usage?.prompt_tokens??usage?.input_tokens,output=usage?.completion_tokens??usage?.output_tokens;
  const knownInput=Number.isSafeInteger(input)&&input>=0,knownOutput=Number.isSafeInteger(output)&&output>=0;
  if(knownInput)item.input+=input;if(knownOutput)item.output+=output;if(!knownInput||!knownOutput)item.unknown++;
  const cutoff=day(Date.now()-30*86400000);items.splice(0,items.length,...items.filter(x=>x.day>=cutoff).slice(-3000));
}
function price(value){
  if(!value||typeof value.model!=='string'||!value.model.trim()||value.model.length>500||!Number.isFinite(value.input)||value.input<0||!Number.isFinite(value.output)||value.output<0||typeof value.currency!=='string'||!value.currency.trim()||value.currency.length>12)throw Error('请输入模型名、非负的每百万 token 单价和币种');
  return {model:value.model.trim(),input:value.input,output:value.output,currency:value.currency.trim()};
}
function valid(item){return item&&/^\d{4}-\d{2}-\d{2}$/.test(item.day)&&['dialogue','presentation','memory','touch-library','probe'].includes(item.role)&&typeof item.model==='string'&&item.model.length<=500&&typeof item.service==='string'&&item.service.length<=500&&['calls','failed','cancelled','input','output','unknown'].every(k=>Number.isSafeInteger(item[k])&&item[k]>=0);}
type RequestUsage = {
  time: number; durationMs: number; character: string; feature: string; provider: string; model: string;
  cachedInput?: number; inputLength: number; outputLength: number; input: number | null; output: number | null; total: number | null;
  status: 'success' | 'failed' | 'cancelled';
};
const fs = require('node:fs');
const files = require('./platform/settings-files.cjs');
let directory = '';
let file = '';
let pending: RequestUsage[] = [];
const count = value => Number.isSafeInteger(value) && value >= 0;

function openGlobal(root: string) {
  directory = root;
  file = root ? require('node:path').join(root, 'model-usage.jsonl') : '';
  pending = [];
}

function append(row: RequestUsage) {
  pending.push(row);
  try {
    files.safe(directory, file);
    fs.mkdirSync(directory, { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size >= 2 * 1024 * 1024) {
      files.safe(directory, file + '.previous');
      fs.renameSync(file, file + '.previous');
    }
    fs.appendFileSync(file, pending.map(item => JSON.stringify(item)).join('\n') + '\n', 'utf8');
    pending = [];
  } catch { pending = pending.slice(-500); }
}

function lengthOf(value): number {
  if (typeof value === 'string') return Array.from(value).length;
  if (Array.isArray(value)) return value.reduce((size, item) => size + lengthOf(item), 0);
  return value ? lengthOf(value.content ?? value.text ?? value.message) : 0;
}

function begin(url, options) {
  const { body, trace } = options;
  const target = file;
  const time = Date.now();
  let done = false;
  return (result?, error?) => {
    if (!target || target !== file || done || typeof body?.model !== 'string') return;
    done = true;
    const durationMs = Math.max(0, Date.now() - time);
    const usage = result?.usage;
    const input = usage?.prompt_tokens ?? usage?.input_tokens;
    const output = usage?.completion_tokens ?? usage?.output_tokens;
    const total = usage?.total_tokens;
    const cached = usage?.prompt_cache_hit_tokens ?? usage?.prompt_tokens_details?.cached_tokens ?? usage?.input_tokens_details?.cached_tokens;
    try {
      append({ time, durationMs, ...(count(cached) ? {cachedInput:cached} : {}), provider: new URL(url).host, model: body.model.trim().slice(0, 500),
        character: String(options.character || trace?.character || '').slice(0, 500),
        feature: String(options.feature || trace?.feature || options.role || options.profile || 'chat').slice(0, 80),
        inputLength: lengthOf(body.messages ?? body.input ?? body.prompt ?? body.text ?? (body.state && JSON.stringify([body.state, body.questions]))),
        outputLength: lengthOf(result?.choices ?? result?.output ?? result?.output_text ?? (result?.answers && JSON.stringify(result.answers))),
        status: !error ? 'success' : options.signal?.aborted || error.code === 'cancel' ? 'cancelled' : 'failed',
        input: count(input) ? input : null, output: count(output) ? output : null,
        total: count(total) ? total : count(input) && count(output) ? input + output : null });
    } catch {}
  };
}

async function measure(url, options, run) {
  const finish = begin(url, options);
  try {
    const result = await run();
    finish(result);
    return result;
  } catch (error) { finish(null, error); throw error; }
}

function globalUsage(page = 0) {
  const rows: RequestUsage[] = [];
  if (file) for (const path of [file + '.previous', file]) {
    for (const line of (files.read(directory, path) || '').split('\n')) {
      if (!line) continue;
      try {
        const row = JSON.parse(line);
        if ([row.time, row.durationMs, row.inputLength, row.outputLength].every(count) &&
          [row.input, row.output, row.total].every(value => value === null || count(value)) &&
          [row.character, row.feature, row.provider, row.model].every(value => typeof value === 'string') &&
          ['success', 'failed', 'cancelled'].includes(row.status)) rows.push(row);
      } catch {}
    }
  }
  rows.push(...pending);
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.provider, row.model]);
    const item = groups.get(key) ?? { provider: row.provider, model: row.model, input: 0, output: 0, total: 0, calls: 0, unknown: 0, durationMs: 0 };
    item.calls++;
    item.input += row.input ?? 0;
    item.output += row.output ?? 0;
    item.total += row.total ?? 0;
    item.durationMs += row.durationMs;
    if (row.input === null || row.output === null) item.unknown++;
    groups.set(key, item);
  }
  const size = 20;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const index = count(page) ? Math.min(page, pages - 1) : 0;
  return { rows: [...groups.values()].sort((first, second) => second.total - first.total), unsaved: !!pending.length,
    requests: rows.reverse().slice(index * size, (index + 1) * size), page: index, pages };
}

module.exports={day,record,price,valid,openGlobal,begin,measure,globalUsage};
