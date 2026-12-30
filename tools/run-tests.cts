const path=require('node:path'),{spawn}=require('node:child_process');
const {discover}=require('./source-discovery.cts');
const root=path.resolve(__dirname,'..');
try{
  const report=discover(root,{roots:['test'],match:file=>/\.test\.(?:cjs|cts|js|ts|mjs|mts)$/.test(file),exclude:['fixtures','__fixtures__']});
  const args=process.argv.slice(2),flags=[],selected=[];
  for(const arg of args){
    if(arg==='--list')continue;
    if(arg.startsWith('--test-name-pattern=')){flags.push(arg);continue;}
    if(/^--test-concurrency=\d+$/.test(arg)){flags.push('--parallel='+arg.split('=')[1]);continue;}
    if(/^--test-timeout=\d+$/.test(arg)){flags.push('--timeout='+arg.split('=')[1]);continue;}
    if(arg==='--test-reporter=spec')continue;
    if(arg==='--test-reporter=dot'){flags.push('--dots');continue;}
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
    const executable=process.versions.bun?process.execPath:'bun';
    const noProxy = [process.env.NO_PROXY || process.env.no_proxy, 'localhost', '127.0.0.1', '::1', '[::1]'].filter(Boolean).join(',');
    const child=spawn(executable,['test','--parallel=4','--timeout=30000','--path-ignore-patterns=output/**',...flags,...files.map(file=>path.join(root,file))],{cwd:root,env:{...process.env,NO_PROXY:noProxy,no_proxy:noProxy},stdio:'inherit',windowsHide:true});
    child.once('error',()=>{console.error('Unable to start test process');process.exitCode=1;});
    child.once('exit',code=>{process.exitCode=code??1;});
  }
}catch(error){console.error(error.message);process.exitCode=1;}
