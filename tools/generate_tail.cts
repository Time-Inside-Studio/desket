// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* Explicit, single-image main-process task. Never loads the personal chat or journal. */
const {app,safeStorage}=require('electron'),fs=require('node:fs'),path=require('node:path');
const ROOT=path.resolve(__dirname,'..'),out=path.join(ROOT,'output/imagegen');
// safeStorage must use the same profile's OS-backed encryption context as the app.
app.setName('ExampleCharacterPet');app.setPath('userData',path.join(app.getPath('appData'),'ExampleCharacterPet'));app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async()=>{
  try{
    if(!process.argv.includes('--confirmed-single-image'))throw new Error('须经用户确认1张图片后才能运行');
    const personal=path.join(app.getPath('appData'),'ExampleCharacterPet');
    const config=JSON.parse(fs.readFileSync(path.join(personal,'companion.json'),'utf8')).image;
    if(!safeStorage.isEncryptionAvailable())throw new Error('当前主进程的系统加密不可用，未发送请求');
    let key;try{key=safeStorage.decryptString(fs.readFileSync(path.join(personal,'companion-image.bin')));}catch(e){throw new Error('系统加密上下文无法解密已保存密钥：'+e.message);}
    if(!key)throw new Error('未能在主进程读取已加密的生图密钥，请在应用中重新保存');
    if(config?.model!=='gpt-image-2.5')throw new Error('已保存模型发生变化，请重新确认模型后再生成');
    const result=await require('../dist/runtime/image-generation.cjs').generate({config,key,prompt:fs.readFileSync(path.join(out,'tail-front-prompt.txt'),'utf8'),file:path.join(out,'tail-front-raw-v1.png'),receipt:path.join(out,'tail-front-request-v1.json')});
    console.log('Saved one image: '+result.file);app.exit(0);
  }catch(e){console.error(e.message);app.exit(1);}
});
