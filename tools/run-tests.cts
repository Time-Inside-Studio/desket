// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path'),{spawn}=require('node:child_process');
const {discover}=require('./source-discovery.cts');
const root=path.resolve(__dirname,'..');
try{
  const report=discover(root,{roots:['test'],match:file=>/\.test\.(?:cjs|cts)$/.test(file),exclude:['fixtures','__fixtures__']});
  const args=process.argv.slice(2),flags=[],selected=[];
  for(const arg of args){
    if(arg==='--list')continue;
    if(/^--test-(?:name-pattern|reporter|concurrency|timeout)=/.test(arg)){flags.push(arg);continue;}
    if(arg.startsWith('-'))throw Error('Unsupported test option');
    let file=path.relative(root,path.resolve(root,arg)).replaceAll('\\','/');
    if(file.endsWith('.test.cjs')&&!report.files.includes(file))file=file.slice(0,-3)+'cts';
    if(!report.files.includes(file))throw Error('Test selection is outside the discovered suite: '+file);
    selected.push(file);
  }
  const files=selected.length?report.files.filter(file=>selected.includes(file)):report.files;
  if(!files.length)throw Error('No tests discovered');
  if(args.includes('--list'))console.log(JSON.stringify({...report,files},null,2));
  else{
    const child=spawn(process.execPath,['--test',...flags,...files],{cwd:root,env:process.env,stdio:'inherit',windowsHide:true});
    child.once('error',()=>{console.error('Unable to start test process');process.exitCode=1;});
    child.once('exit',code=>{process.exitCode=code??1;});
  }
}catch(error){console.error(error.message);process.exitCode=1;}
