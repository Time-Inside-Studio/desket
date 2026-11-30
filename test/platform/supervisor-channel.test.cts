// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),{PassThrough}=require('node:stream');
test('private .NET pipe preamble is accepted once; Chinese request/reply survives UTF8 framing',async()=>{
  const input=new PassThrough(),output=new PassThrough(),io=require('../../dist/runtime/platform/supervisor-channel.cjs').channel({input,output});
  const ready=new Promise(resolve=>io.on(resolve));input.write('\uFEFF'+JSON.stringify({event:'bootstrap',profile:'合成资料'})+'\n');assert.equal((await ready).profile,'合成资料');
  const request=io.request('send',{childId:3,line:'普通设置'},1000);const frame=JSON.parse(output.read().toString('utf8'));assert.equal(frame.line,'普通设置');input.write(JSON.stringify({event:'reply',id:frame.id,result:{ok:true}})+'\n');assert.deepEqual(await request,{ok:true});io.close();
});
test('Windows named pipe transport carries private JSON independently of Electron GUI stdin',{skip:process.platform!=='win32',timeout:5000},async t=>{
  const net=require('node:net'),name='\\\\.\\pipe\\PetPlatform-'+require('node:crypto').randomUUID();let peer,accepted;const connection=new Promise(resolve=>{accepted=resolve;});
  const server=net.createServer(socket=>{peer=socket;accepted();});t.after(()=>{peer?.destroy();server.close();});await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(name,resolve);});
  const io=await require('../../dist/runtime/platform/supervisor-channel.cjs').connect(['--supervisor-pipe='+name]);t.after(()=>io.close());await connection;const received=new Promise(resolve=>io.on(resolve));peer.write(JSON.stringify({event:'bootstrap',text:'合成管道'})+'\n');assert.equal((await received).text,'合成管道');
  await assert.rejects(require('../../dist/runtime/platform/supervisor-channel.cjs').connect(['--supervisor-pipe=tcp://127.0.0.1:1234']));
});
