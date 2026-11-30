// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
/* Hidden Electron integration checks; never uses the user's save directory. */
const {app,BrowserWindow,ipcMain,Menu}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {existsSync}=require('node:fs');
const source=path.resolve(__dirname,'..');
const requestedRoot=path.resolve(process.argv.find(a=>a.startsWith('--root='))?.slice(7)||source);
const root=!existsSync(requestedRoot)&&existsSync(requestedRoot+'.asar')?requestedRoot+'.asar':requestedRoot;
let S,manifest,state;
const out=path.join(source,'qa/layered'),windows=[],checks=[],errors=[];
const reportName=root===source?'render-check.json':'packaged-render-check.json';
app.setPath('userData',path.join(out,'electron-profile'));app.commandLine.appendSwitch('disable-gpu');
const snapshot=()=>structuredClone(state),delay=ms=>new Promise(r=>setTimeout(r,ms));
function broadcast(){for(const w of windows)if(!w.isDestroyed())w.webContents.send('state:update',snapshot());}
function patch(p){state.settings=S.validateSettings(p,state.settings);broadcast();return snapshot();}
ipcMain.handle('state:get',snapshot);ipcMain.handle('settings:save',(_e,p)=>patch(p));
ipcMain.handle('pet:part',(_e,p)=>{state.sceneContext=S.partInteract(state,p,Date.now(),state.renderPose||state.settings.pose);broadcast();return state.sceneContext;});
ipcMain.handle('appearance:normal',()=>patch({adultMode:false,outfit:'work',headwear:'helmet',waist:'none',shoes:false}));
ipcMain.handle('journal:list',()=>({items:[],cursor:null}));ipcMain.handle('home:refresh',snapshot);
ipcMain.on('pet:notice',(_e,text)=>errors.push(text));
async function windowFor(file,width=1200,height=1020){
  const w=new BrowserWindow({show:false,width,height,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),contextIsolation:true,sandbox:true,backgroundThrottling:false,offscreen:true}});
  windows.push(w);w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);});
  await w.loadFile(path.join(root,'src',file));return w;
}
async function wait(w,expression){for(let i=0;i<100;i++){if(await w.webContents.executeJavaScript(expression))return;await delay(60);}throw new Error('Timed out: '+expression);}
function check(label,value){assert.ok(value,label);checks.push(label);}
async function change(w,id,value){await w.webContents.executeJavaScript(`(()=>{const e=document.getElementById(${JSON.stringify(id)});e[e.type==='checkbox'?'checked':'value']=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);}
async function shot(w,name){await w.webContents.executeJavaScript('window.__panelPortraits?.forEach(p=>p.draw(performance.now()))');w.webContents.invalidate();await delay(160);await fs.writeFile(path.join(out,name+'.png'),(await w.webContents.capturePage()).toPNG());}
app.whenReady().then(async()=>{
  try{
    await fs.mkdir(out,{recursive:true});
    S=require(path.join(root,'dist/runtime/state.cjs'));
    manifest=require(path.join(root,'assets/manifest.json'));
    state={...S.defaults(),sleeping:false,displays:[],version:'QA',customPack:null,greeting:'坐。今天忙完了？',events:[],shortcuts:[]};
    state.settings.autoSleep=false;
    const panel=await windowFor('panel.html');await wait(panel,'window.__panelReady===true');
    await panel.webContents.executeJavaScript("document.querySelector('[data-tab=interaction]').click()");
    await wait(panel,'window.__panelPortraits.every(p=>p.ready)');
    const decoded=await panel.webContents.executeJavaScript(`(async()=>{const m=await fetch('../assets/manifest.json').then(r=>r.json());let n=0;for(const a of Object.values(m.composition.assets)){await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>{if(im.naturalWidth!==502||im.naturalHeight!==760)return reject(new Error(a.file));n++;resolve();};im.onerror=()=>reject(new Error(a.file));im.src='../assets/'+a.file;});}return n;})()`);
    check('all runtime layers decode at shared canvas size',decoded===Object.keys(manifest.composition.assets).length);
    await change(panel,'outfit','shirt');await wait(panel,"window.__panelPortraits[1].rig.bundle?.settings.outfit==='shirt'");
    check('draft preview leaves saved clothes unchanged',state.settings.outfit==='work');
    await panel.webContents.executeJavaScript("document.getElementById('cancel-appearance').click()");await wait(panel,"window.__panelPortraits[1].rig.bundle?.settings.outfit==='work'");
    check('cancel restores actual clothes',state.settings.outfit==='work');
    await change(panel,'pose','back-standing');await wait(panel,"window.__panelPortraits[1].rig.bundle?.pose==='back-standing'");
    check('back preview has no face controls',await panel.webContents.executeJavaScript("document.getElementById('face-preview-controls').hidden"));
    await shot(panel,'editor-back-standing');
    await change(panel,'outfit','suit');await wait(panel,"window.__panelPortraits[1].rig.bundle?.pose==='standing' && window.__panelPortraits[1].rig.bundle.settings.outfit==='suit'");
    check('unsupported back suit preserves clothes and turns front',await panel.webContents.executeJavaScript("document.getElementById('pose').value==='standing' && document.querySelector('#pose option[value=back-standing]').disabled"));
    await change(panel,'outfit','yukata');await change(panel,'headwear','towel');
    await panel.webContents.executeJavaScript("document.getElementById('apply-appearance').click()");await wait(panel,"window.__appearanceEditor().draft===null && window.__panelPortraits.every(p=>p.rig.bundle?.settings.outfit==='yukata')");
    check('apply persists outfit and headwear',state.settings.outfit==='yukata'&&state.settings.headwear==='towel');
    const eye=Object.keys(manifest.composition.poses.standing.eyes)[2];await change(panel,'preview-eyes',eye);await delay(180);
    check('preview expressions are not persisted',!Object.hasOwn(state.settings,'eyes')&&await panel.webContents.executeJavaScript(`window.__appearanceEditor().previewFace.eyes===${JSON.stringify(eye)}`));
    await shot(panel,'editor-yukata');
    await panel.webContents.executeJavaScript("document.getElementById('preview-auto').click()");
    const matrix=await panel.webContents.executeJavaScript(`(async()=>{
      const m=await fetch('../assets/manifest.json').then(r=>r.json()),p=window.__panelPortraits[1],base=await window.desket.get();let count=0;
      for(const [pose,info] of Object.entries(m.composition.poses))for(const outfit of Object.keys(info.bodies).filter(o=>!window.DesketComposition.restricted({outfit:o})&&o!=='bath-safe')){
        await p.update({...base,sleeping:false,settings:{...base.settings,pose,outfit,headwear:'none',waist:'none'}});p.draw(performance.now());
        if(!p.ready||p.rig.bundle.pose!==pose||!p.ctx.getImageData(0,0,p.canvas.width,p.canvas.height).data.some((v,i)=>i%4===3&&v>20))throw new Error(pose+':'+outfit);
        if(info.back&&p.rig.bundle.face.length)throw new Error('back face');count++;
      }return count;
    })()`);
    check('every ordinary body/pose combination renders',matrix===30);
    patch({adultMode:true});
    for(const outfit of ['exposed','underwear']){
      for(const pose of Object.keys(manifest.composition.poses)){
        await change(panel,'outfit',outfit);await change(panel,'pose',pose);
        await wait(panel,`window.__panelPortraits[1].rig.bundle?.settings.outfit===${JSON.stringify(outfit)} && window.__panelPortraits[1].rig.bundle.pose===${JSON.stringify(pose)}`);
        await panel.webContents.executeJavaScript("document.getElementById('apply-appearance').click()");
        await wait(panel,`window.__panelPortraits.every(p=>p.ready && p.rig.bundle?.settings.outfit===${JSON.stringify(outfit)} && p.rig.bundle.pose===${JSON.stringify(pose)})`);
        check(outfit+' '+pose+' previews and applies',state.settings.outfit===outfit&&state.settings.pose===pose);
      }
      patch({adultMode:false});await wait(panel,"window.__panelPortraits.every(p=>p.ready && p.rig.bundle?.settings.outfit==='work')");
      check(outfit+' adult mode off restores safe body',state.settings.outfit==='work'&&await panel.webContents.executeJavaScript(`document.querySelector('#outfit option[value="${outfit}"]').disabled`));
      patch({adultMode:true});
    }
    patch({adultMode:false});
    patch({pose:'standing',outfit:'work',headwear:'helmet',waist:'none'});await delay(200);
    panel.setSize(760,680);await delay(160);check('panel has no horizontal overflow at minimum width',await panel.webContents.executeJavaScript('document.documentElement.scrollWidth<=innerWidth'));await shot(panel,'editor-small');
    const pet=await windowFor('pet.html',440,600);await wait(pet,'window.__petReady===true');
    const {clothingMenu}=require(path.join(root,'dist/runtime/appearance-menu.cjs'));
    for(const [headwear,label] of [['towel','头巾（毛巾）'],['eyemask','眼罩']]){
      const menu=Menu.buildFromTemplate(clothingMenu(state.settings,{},patch,()=>assert.fail('must not open workshop')));
      menu.items.find(i=>i.label==='头饰').submenu.items.find(i=>i.label===label).click();
      check('native menu applies '+headwear,state.settings.headwear===headwear&&!state.settings.helmet);
      for(const pose of Object.keys(manifest.composition.poses)){
        patch({pose,outfit:'casual'});
        const id=manifest.composition.poses[pose].headwear[headwear];
        await wait(panel,`window.__panelPortraits.every(p=>p.ready && p.rig.bundle?.pose===${JSON.stringify(pose)} && p.rig.bundle.settings.headwear===${JSON.stringify(headwear)} && !!p.rig.bundle.images[${JSON.stringify(id)}])`);
        await wait(pet,`window.__petReady===true && document.querySelector('#pet').dataset.pose===${JSON.stringify(pose)} && document.querySelector('#pet').dataset.outfit==='casual'`);
        check('native menu '+headwear+' renders on '+pose,true);
        if(pose==='standing'||pose==='sitting'){await delay(450);await shot(pet,'desktop-'+headwear+'-'+pose);}
      }
    }
    patch({pose:'standing',outfit:'work',headwear:'helmet'});
    for(const outfit of ['exposed','underwear']){
      for(const pose of Object.keys(manifest.composition.poses)){
        patch({adultMode:true,outfit,pose});
        await wait(pet,`window.__petReady===true && document.querySelector('#pet').dataset.outfit===${JSON.stringify(outfit)} && document.querySelector('#pet').dataset.pose===${JSON.stringify(pose)}`);
        check(outfit+' '+pose+' desktop renders',true);
      }
      patch({adultMode:false});await wait(pet,"window.__petReady===true && document.querySelector('#pet').dataset.outfit==='work'");
      check(outfit+' desktop clears private art when disabled',state.settings.outfit==='work');
    }
    patch({outfit:'work',pose:'standing'});
    await change(panel,'outfit','swim');await panel.webContents.executeJavaScript("document.getElementById('apply-appearance').click()");
    await wait(pet,'window.__petReady===true');await delay(180);await shot(pet,'desktop-swim');
    for(const pose of ['back-standing','back-sitting']){
      patch({pose,outfit:'work',headwear:'none'});await wait(panel,`window.__panelPortraits.every(p=>p.rig.bundle?.pose===${JSON.stringify(pose)})`);
      const points=pose==='back-standing'?{occiput:[.44,.16],back:[.45,.40],buttocks:[.68,.64]}:{occiput:[.50,.17],back:[.50,.42],buttocks:[.74,.76]};
      check(pose+' canvas alpha picking reaches all three independent back points',await panel.webContents.executeJavaScript(`(()=>{const p=window.__panelPortraits[1];p.draw(performance.now());const b=p.box,t=p.info.contentTop;return Object.entries(${JSON.stringify(points)}).every(([part,[u,v]])=>p.partAt(b.x+u*b.width,b.y+(t+(1-t)*v)*b.height)===part);})()`));
      check(pose+' panel enables new named buttons',await panel.webContents.executeJavaScript("['back','occiput','buttocks'].every(part=>{const b=document.querySelector('#panel-parts [data-part='+part+']');return !b.hidden&&!b.disabled;})"));
    }
    check('desktop and panel resolve the same pose',await panel.webContents.executeJavaScript("window.__panelPortraits.every(p=>p.rig.bundle?.pose==='back-sitting')"));
    await shot(pet,'desktop-back-sitting');
    state.sceneContext=S.partInteract(state,'torso');const scene=await windowFor('scene.html',860,720);await wait(scene,'window.__sceneReady===true');
    check('scene shares back composition without part buttons',await scene.webContents.executeJavaScript("window.__scenePortrait.pose==='back-sitting' && !document.querySelector('[data-part]') && !!document.querySelector('#message')"));
    check('new lines remain authored, not game quotations',['original','adaptation'].includes(state.sceneContext.kind)&&!!state.sceneContext.provenance&&state.sceneContext.sourceIds.length===0);
    for(const [part,label] of [['back','背部'],['occiput','后脑勺'],['buttocks','屁股']]){
      await scene.webContents.executeJavaScript(`window.desket.part(${JSON.stringify(part)})`);
      check('scene interaction routes '+label,state.sceneContext.part===part);
    }
    await shot(scene,'scene-back-sitting');
    state.renderPose='standing';for(const w of [pet,panel,scene])w.webContents.send('pet:motion',{pose:'standing',walking:false,direction:1,speed:0});
    await wait(panel,"window.__panelPortraits.every(p=>p.rig.bundle?.pose==='standing')");await wait(scene,"window.__scenePortrait.pose==='standing'");
    check('temporary automatic front pose synchronizes all portrait windows',state.settings.pose==='back-sitting');delete state.renderPose;
    check('front pose hides rear-only buttons in panel and scene stays button-free',await panel.webContents.executeJavaScript("['back','occiput','buttocks'].every(p=>document.querySelector('#panel-parts [data-part='+p+']').hidden)")&&await scene.webContents.executeJavaScript("!document.querySelector('[data-part]')"));
    state.bathSession={id:'qa-bath',step:1,completed:false};patch({outfit:'swim',headwear:'eyemask',waist:'backpack',shoes:true});
    const bath=await windowFor('bath.html',780,720);await wait(bath,'window.__bathReady===true');
    check('bath forces protected body without user accessories',await bath.webContents.executeJavaScript("window.__bathView==='foam' && window.__bathPortrait.rig.bundle.settings.outfit==='bath-safe' && window.__bathPortrait.rig.bundle.settings.headwear==='none' && window.__bathPortrait.rig.bundle.settings.waist==='none'"));await shot(bath,'bath-safe');
    // Rapid state replacement must converge without stale pose or clothing.
    for(let i=0;i<12;i++)patch({pose:i%2?'back-standing':'sitting',outfit:i%2?'shirt':'work'});
    await wait(panel,"window.__panelPortraits[0].rig.bundle?.pose==='back-standing' && window.__panelPortraits[0].rig.bundle.settings.outfit==='shirt'");
    check('rapid replacement commits latest request',await panel.webContents.executeJavaScript("window.__panelPortraits[0].rig.error===null"));
    const frame='data:image/png;base64,'+(await fs.readFile(path.join(root,'assets/standing-work.png'))).toString('base64');
    state.customPack={id:'qa-pack',fps:8,states:{idle:[frame],walk:[frame],sit:[frame],sleep:[frame],drag:[frame]}};patch({mode:'custom',pose:'back-standing'});
    await wait(pet,"document.querySelector('#pet').dataset.renderMode==='custom' && window.__petReady===true");
    check('custom packs stay whole-frame and retain frontal hit anatomy',await pet.webContents.executeJavaScript("document.querySelector('#pet').dataset.pose==='standing'"));
    patch({mode:'original',outfit:'work'});state.sleeping=true;broadcast();
    await wait(pet,"document.querySelector('#pet').dataset.pose==='sitting' && document.querySelector('#pet').dataset.renderMode==='layered'");
    check('sleep overrides back pose without changing saved pose',state.settings.pose==='back-standing');
    check('no runtime errors',errors.length===0);
    const report={ok:true,root,decoded,ordinaryCombinations:matrix,checks,errors};await fs.writeFile(path.join(out,reportName),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));app.exit(0);
  }catch(error){await fail(error);}
}).catch(fail);
async function fail(error){
  const report={ok:false,root,checks,errors,error:String(error),stack:error.stack};
  console.error(report);
  try{await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,reportName),JSON.stringify(report,null,2));}
  catch(writeError){console.error('Cannot write verification report:',writeError);}
  app.exit(1);
}
