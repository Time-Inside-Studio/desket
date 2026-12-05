// Explicit isolated verification entry, using production controllers and IPC.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){for(let i=0;i<240;i++){if(await fn())return;await wait(75);}throw Error('等待超时：'+label);}
async function run({app,host,library,settings,plugins,root,QA}){
  const {BrowserWindow}=require('desket-host'),checks=[],errors=[];let passed=false;
  const js=(win,code)=>win.webContents.executeJavaScript(code),check=(name,value)=>{assert.ok(value,name);checks.push(name);console.log('PASS '+name);};
  app.on('web-contents-created',(_e,c)=>c.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);}));
  const source=process.argv.includes('--archive-restart')?'restart':'first';
  try{
    assert.ok(process.argv.includes('--smoke-test')&&path.resolve(root)===path.join(path.resolve(QA),'smoke-data'));
    await app.whenReady();await plugins.ready;await until(()=>!!host.window(),'管理窗口');const manager=host.window();await until(()=>js(manager,'window.__platformReady===true'),'管理页就绪');
    if(source==='first')for(const key of ['kumade','tojiro']){const preview=await library.preview(path.join(QA,'fixtures',key));await library.install(preview.token);}
    host.changed();host.navigate({page:'library'});await until(()=>js(manager,'!!document.querySelector("[data-open-archive=\\"example-work.kumade\\"]")'),'自动发现已安装角色');
    const identity={characterId:'example-work.kumade',version:'1.1.0'},call=(cmd,input={})=>js(manager,`window.platform.archive(${JSON.stringify(cmd)},${JSON.stringify({...identity,...input})})`);
    const before=JSON.stringify({characters:fs.existsSync(path.join(root,'characters'))?fs.readdirSync(path.join(root,'characters')):[],profiles:fs.existsSync(path.join(root,'platform-profiles.json'))?fs.readFileSync(path.join(root,'platform-profiles.json'),'utf8'):null});
    await js(manager,'document.querySelector("[data-open-archive=\\"example-work.kumade\\"]").click()');await until(()=>js(manager,'document.querySelector("#page-archive [data-archive-ready]")?.dataset.archiveReady==="true"'),'档案页面就绪');
    const data=await call('catalog');check('management reads real ExampleCharacterC archive',data.ok&&data.facts.length===24&&data.files.length===6);check('no role starts from archive reading',host.controller.view().instances.length===0);check('archive reading creates no role saves',before===JSON.stringify({characters:fs.existsSync(path.join(root,'characters'))?fs.readdirSync(path.join(root,'characters')):[],profiles:fs.existsSync(path.join(root,'platform-profiles.json'))?fs.readFileSync(path.join(root,'platform-profiles.json'),'utf8'):null}));
    await js(manager,'document.querySelector("#ba-view").value="original";document.querySelector("#ba-view").dispatchEvent(new Event("change"));document.querySelector("[data-category=relations]").click()');check('seven original relations render',await js(manager,'document.querySelectorAll(".ba-relation-node").length===7'));
    for(const file of data.files)check('real document '+file.id,(await call('document',{id:file.id,revision:data.revision})).ok);
    check('source evidence exists',(await call('evidence',{id:data.facts[0].sourceIds[0],revision:data.revision})).ok);
    check('full document search',(await call('search',{id:'示例角色C',revision:data.revision})).ids.length>0);
    await js(manager,'document.querySelector("#ba-search").value="不可能匹配的随机词abcdef";document.querySelector("#ba-search").dispatchEvent(new Event("input"))');await wait(350);check('search empty state',await js(manager,'document.querySelector("#ba-content").textContent.includes("没有匹配")'));
    const repo=new (require('./platform/relationship-graph.cjs').RelationshipGraph)({library,content:settings.content,readAvatar:()=>null}),group=settings.content.groupFor(identity.characterId),g=repo.snapshot(group,{canon:true,spoilers:true}).graph,n=g.nodes.find(n=>n.characterId===identity.characterId);
    repo.save({action:'save',groupId:group,nodeId:n.id,anchor:n.editAnchor,revision:g.revision,patch:{fields:{name:'示例角色C·个人档案验收'},additions:[{id:'archive-check',kind:'note',title:'档案共用笔记',text:'来自人际网的同一份个人修改'}],changes:[]}},{canon:true,spoilers:true});
    const changed=await call('catalog');check('same personal name and note as graph',changed.effective.name==='示例角色C·个人档案验收'&&changed.effective.details.some(d=>d.text.includes('同一份个人修改')));check('package original preserved',changed.identity.name==='示例角色C');check('stale catalog rejected',!!(await call('search',{id:'示例角色C',revision:data.revision})).error);
    await js(manager,'document.querySelector("#ba-search").value="";document.querySelector("#ba-view").value="effective";document.querySelector("#ba-view").dispatchEvent(new Event("change"));[...document.querySelectorAll(".ba-actions button")].find(b=>b.textContent==="重新读取").click()');await until(()=>js(manager,'document.querySelector("#page-archive h1").textContent.includes("个人档案验收")'),'刷新共用修改');
    await wait(250);fs.writeFileSync(path.join(QA,source+'-effective.png'),(await manager.webContents.capturePage()).toPNG());
    await js(manager,'[...document.querySelectorAll(".ba-actions button")].find(b=>b.textContent==="打开完整人际网").click()');
    await until(()=>js(manager,`window.RelationGraph?.inspection().selected===${JSON.stringify(n.id)}`),'在平台关系网定位当前人物');
    check('graph link locates same identity in the platform',await js(manager,'!!document.querySelector("#page-graph")'));
    const fresh=repo.snapshot(group,{canon:true,spoilers:true}).graph,node=fresh.nodes.find(r=>r.id===n.id);repo.save({action:'reset',groupId:group,nodeId:node.id,anchor:node.editAnchor,revision:fresh.revision},{canon:true,spoilers:true});
    // A new package is imported after UI startup, without changing the source list.
    if(source==='first'){const preview=await library.preview(path.join(QA,'fixtures','new'));await library.install(preview.token);}host.changed();host.navigate({page:'library'});
    await until(()=>js(manager,'!!document.querySelector("[data-open-archive=\\"test.archive.new\\"]")'),'新角色自动入口');check('newly imported role appears automatically',true);
    await js(manager,'document.querySelector("[data-open-archive=\\"example-work.tojiro\\"]").click()');await until(()=>js(manager,'document.querySelector("#page-archive h1").textContent.includes("示例角色B")'),'示例角色B档案');
    await js(manager,'document.querySelector("[data-category=files]").click()');check('structured-only role has explicit no-documents state',await js(manager,'document.querySelector("#ba-content").textContent.includes("未提供独立档案文档")'));
    const denied=await js(manager,'window.platform.archive("catalog",{characterId:"missing.role",version:"1.0.0"})');check('invalid installed selection rejected',!!denied.error);
    const runtimes=[];
    for(const [characterId,version]of [['example-work.kumade','1.1.0'],['example-work.tojiro','1.2.0']]){
      const started=await host.controller.start({characterId,version});check('start '+characterId,started.ok);runtimes.push(started.instanceId);
      const live=settings.liveRoles.get(started.instanceId);await until(()=>!!settings.liveRoles.get(started.instanceId),'运行角色');live.open('bunji');
      await until(()=>!!BrowserWindow.getAllWindows().find(w=>!w.isDestroyed()&&w.webContents.getURL().includes('panel.html')&&w.webContents.getURL().includes('')),'角色手记');
      let panel;await until(async()=>{for(const w of BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().includes('panel.html'))){if(await js(w,`window.desket.characterPack().then(p=>p.characterId===${JSON.stringify(characterId)})`)){panel=w;return true;}}return false;},'所属角色面板');
      await until(()=>js(panel,'window.__characterArchiveReady===true'),'手记档案');const roleData=await js(panel,'window.desket.archive("catalog")');check('notebook bound to '+characterId,roleData.identity.characterId===characterId);
      const pet=live.sharedChat.windows().pet;check('pet cannot read archive',!!(await js(pet,'window.desket.archive("catalog")')).error);check('role renderer cannot use manager archive channel',await js(pet,'typeof window.platform==="undefined"'));
    }
    check('two independent runtimes remain active',host.controller.view().instances.filter(r=>r.phase==='running').length===2);
    check('no renderer errors',errors.length===0);passed=true;
  }catch(error){errors.push(error.stack);console.error(error.stack);}
  finally{
    const stopped=await host.controller.stopAll({preserveRoster:false});const closed=await host.closeForQuit();
    fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,source+'-report.json'),JSON.stringify({ok:passed&&closed.closed,packaged:app.isPackaged,checks,errors,stopped,closed},null,2));
    if(passed&&closed.closed)app.quit();else app.exit(1);
  }
}
module.exports={run};
