// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const States=require('../dist/runtime/substate-catalog.cjs'),presets=require('../dist/runtime/resource-presets.cjs');
const rows=States.report(presets),categories={};
for(const row of rows)categories[row.category]=(categories[row.category]||0)+1;
const failures=rows.filter(row=>!row.available||!row.filesPresent);
const report={ok:!failures.length,total:rows.length,builtins:rows.filter(r=>!['original','default'].includes(r.id)).length,scopes:new Set(rows.map(r=>r.scope)).size,categories,failures,rows};
const output=path.resolve(__dirname,'../qa/substate-coverage.json');
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2));
console.log(JSON.stringify({ok:report.ok,total:report.total,builtins:report.builtins,scopes:report.scopes,categories,failures:failures.length,output},null,2));
if(failures.length)process.exitCode=1;
