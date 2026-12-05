'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {BrowserWindow} = require('desket-host');

async function run({check,chat,click,js,until,calls,service,store,controller,output}) {
  const find = fragment => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes(fragment));
  const dialogueCalls = () => calls.filter(call=>call.model==='local-dialogue');
  const faceCalls = () => calls.filter(call=>call.messages[0].content.startsWith('只为本轮表情排演'));
  const execute = (window, code) => window.webContents.executeJavaScript(code);
  const command = (window,name,input = {}) => execute(window,`scene.command(${JSON.stringify(name)},${JSON.stringify(input)})`);
  const pickerWindow = () => find('/scenario-library-20261124/index.html');
  const stageWindow = () => find('/scenario-controls-20261124/index.html');
  const sceneRadio = 'input[name="inline-chat-mode"][value="scenario"]';
  await click(sceneRadio);
  await until(() => js('!!document.querySelector("#chat-open-scene-catalog:enabled")'),'本体新版情景入口');
  await click('#chat-open-scene-catalog');
  await until(() => pickerWindow()?.isVisible(),'本体打开场景库');
  const picker = pickerWindow();
  const menu = await command(picker,'boot');
  const rest = menu.find(view => view.id === 'genba/Background_genba_tsumeshonai');
  const start = rest.configurations.find(config => config.ready && config.roles.length >= 3);
  assert.ok(start,'缺少休息室配置');
  const [stays,leaves] = start.roles.map(role => role.id);
  const nextView = menu.find(view => view.area === rest.area && view.id !== rest.id && view.configurations.some(config => config.ready
    && config.roles.some(role => role.id === stays) && config.roles.some(role => role.id !== stays && role.id !== leaves)));
  const next = nextView.configurations.find(config => config.ready && config.roles.some(role => role.id === stays)
    && config.roles.some(role => role.id !== stays && role.id !== leaves));
  const joins = next.roles.find(role => role.id !== stays && role.id !== leaves).id;
  const background = '先巡查再回来喝茶';
  let openingError;
  void command(picker,'start',{id:start.id,variant:start.defaultVariant,ids:[stays,leaves],background})
    .catch(error => { if (!picker.isDestroyed()) openingError = error; });
  await until(() => {
    if (openingError) throw openingError;
    return stageWindow()?.isVisible() && service.active?.live;
  },'真实模型生成开场');
  const firstStage = stageWindow();
  const firstSession = service.active.id;
  check('本体场景库调用平台文字模型，不启动桌宠实例',dialogueCalls().length===1&&controller.view().instances.length===0);
  check('整轮只额外请求一次表情，听众来自在场角色',faceCalls().length===1&&service.active.live.faces.source==='model'
    &&service.active.live.faces.listeners.length===1&&service.active.live.faces.listeners[0].actor!==service.active.live.speaker);
  check('载入原作对白框',await execute(firstStage,`document.querySelector('#dialogue.original-frame img').naturalWidth > 0`));
  const destination = {id:next.id,variant:next.defaultVariant,ids:[stays,joins]};
  await assert.rejects(command(firstStage,'travel',destination),/先结束本轮/);
  await command(firstStage,'pause');
  if(process.argv.includes('--scenario-joint-probe')){
    const visibleRole=await execute(firstStage,`[...document.querySelectorAll('.actor')].find(actor=>actor.dataset.facing==='rear')?.dataset.role`);
    await command(firstStage,'turn',{text:'大家听我说。',target:visibleRole||stays});
    await until(()=>service.active?.live,'校验听众眼神的对白');
    const listener=service.active.live.faces.listeners[0];
    assert.ok(listener);
    await until(()=>execute(firstStage,`[...document.querySelectorAll('.actor')].some(actor=>actor.dataset.role===${JSON.stringify(listener.actor)}&&actor.dataset.emotion===${JSON.stringify(listener.emotion)})`),'实窗听众眼神',5500);
    check('舞台实际绘制正面听众配置的眼神',true);
    await command(firstStage,'pause');
  }
  async function speak(window,text,target,follow=false) {
    const callCount = dialogueCalls().length, previousFaces = faceCalls().length;
    await command(window,'turn',{text,target,follow});
    await until(() => !!service.active?.live,'本轮模型回复');
    await until(() => execute(window,`(() => {
      const actor = [...document.querySelectorAll('.actor')].find(node => node.dataset.role === ${JSON.stringify(target)});
      const camera = document.getElementById('camera');
      return actor && camera.dataset.framing === 'upper-body' && document.querySelector('.camera-fill')?.naturalWidth > 0;
    })()`),'切换到当前取景的上半身特写');
    while (service.active?.batch) {
      await until(() => !service.active?.batch || !!service.active?.live,'下一句');
      const live = service.active?.live;
      if (!live) break;
      await command(window,'ack',{id:live.id});
      await until(() => service.active?.live?.id !== live.id,'本句已确认');
    }
    assert.equal(dialogueCalls().length,callCount+1);
    assert.equal(faceCalls().length,previousFaces+1);
    return JSON.parse(dialogueCalls().at(-1).messages.at(-1).content);
  }
  const oldFact = '窗边放着一把红伞';
  await speak(firstStage,`${oldFact}。【把伞递过去】`,leaves);
  const lines = structuredClone(service.active.row.lines);
  await assert.rejects(command(firstStage,'travel',{...destination,variant:'bad-environment'}),/没有这种天气/);
  assert.deepEqual(service.active.row.lines,lines);
  let swapError;
  void command(firstStage,'travel',destination).catch(error => { if (!firstStage.isDestroyed()) swapError = error; });
  await until(() => {
    if (swapError) throw swapError;
    return firstStage.isDestroyed() && stageWindow()?.isVisible();
  },'场内换景完成');
  const secondStage = stageWindow();
  assert.equal(service.active.id,firstSession);
  assert.deepEqual(service.active.row.lines.slice(0,-1),lines);
  check('同一会话切换出场角色，保留背景及已确认对白',service.active.row.topic===background&&service.cast(service.active).some(role => role.characterId===joins));
  const joined = await speak(secondStage,'现在桌上有蓝色册子。',joins);
  check('入场和换场后均采用当前发言角色的上半身特写',true);
  check('新到场角色单独发言时，请求不包含缺席期间内容',!JSON.stringify(joined).includes(oldFact));
  const together = await speak(secondStage,'大家接着聊。',stays,true);
  const byRole = new Map(together.speakers.map(speaker => [speaker.profile.speaker.id,speaker.personallyHeard]));
  check('多角色同轮提交时，亲历对白按角色分开',JSON.stringify(byRole.get(stays)).includes(oldFact)
    && !JSON.stringify(byRole.get(joins)).includes(oldFact) && !JSON.stringify(together.completedConversation).includes(oldFact));
  void command(secondStage,'exit').catch(() => {});
  await until(() => !service.active,'退出演出舞台');
  const record = store.session(firstSession);
  check('已结束记录保留两幕与所有曾出场角色',record.lines.some(line => line.name==='换场')&&record.participants.length===3);
  await assert.rejects(service.summary(record.id),/不整理成共享长期记忆/);
  if (process.argv.includes('--scenario-rain-probe')) {
    await click('#chat-open-scene-catalog');
    await until(() => pickerWindow()?.isVisible(),'雨天专项场景库');
    const bunji = 'example-work.bunji';
    const yard = menu.find(view => view.id === 'genba/Background_genba_shizaiokiba');
    const yardConfig = yard.configurations.find(config => config.ready && config.roles.some(role => role.id === bunji));
    const restConfig = rest.configurations.find(config => config.ready && config.roles.some(role => role.id === bunji));
    assert.ok(yardConfig && restConfig,'缺少示例角色场景配置');
    const rainy = view => view.variants.find(variant => variant.id.endsWith('_ame')).id;
    const enter = pickerWindow();
    let failure;
    void command(enter,'start',{id:yardConfig.id,variant:rainy(yard),ids:[bunji]}).catch(error => { if (!enter.isDestroyed()) failure = error; });
    await until(() => { if (failure) throw failure; return stageWindow()?.isVisible() && service.active?.live; },'工地雨天开场');
    const yardStage = stageWindow();
    const lastConditions = () => JSON.parse(dialogueCalls().at(-1).messages.at(-1).content).scene.conditions;
    check('开场模型收到示例角色干爽和露天落雨',lastConditions().bodyState.surface==='dry'&&lastConditions().rainReachesStage);
    await command(yardStage,'pause');
    const rainPosition = () => execute(yardStage,'document.querySelector("#stage-rain:not([hidden]) i")?.getBoundingClientRect().top');
    const firstPosition = await rainPosition();
    assert.equal(typeof firstPosition,'number');
    await until(async () => (await rainPosition()) !== firstPosition,'雨线移动');
    const surface = (window,state) => execute(window,`document.querySelector('.actor[data-role="${bunji}"]').dataset.rainSurface === '${state}'`);
    await execute(yardStage,'document.querySelector(".environment-menu:not(.travel-menu) summary").click(); document.querySelector("#rain-action").click()');
    await until(() => surface(yardStage,'wet'),'露天淋湿');
    await until(() => execute(yardStage,'!!document.querySelector("[data-rain-art=original],.rain-wet:not([hidden])") && document.querySelector("#rain-action").disabled'),'湿身图层已画出');
    check('露天雨线动画与淋湿按钮生效',true);
    fs.writeFileSync(path.join(output,'rain-outside.png'),(await yardStage.capturePage()).toPNG());
    const wet = await speak(yardStage,'你还好吗？',bunji);
    check('雨中示例角色的下一轮模型请求读取湿身',wet.scene.conditions.bodyState.surface==='wet');
    await execute(yardStage,`(() => {
      const choose = (id,value) => { const field = document.getElementById(id); field.value = value; field.dispatchEvent(new Event('change')); };
      document.querySelector('.travel-menu summary').click();
      choose('travel-view',${JSON.stringify(rest.id)});
      choose('travel-config',${JSON.stringify(restConfig.id)});
    })()`);
    check('工地雨天换到休息室默认沿用雨天',await execute(yardStage,'document.querySelector("#travel-variant").value')===rainy(rest));
    await until(() => execute(yardStage,'!!document.querySelector("#travel-submit:enabled") && document.querySelector(".travel-menu").open'),'换景按钮可操作');
    await execute(yardStage,'void document.querySelector("#travel-submit").click()');
    await until(async () => {
      if (!yardStage.isDestroyed()) {
        const failure = await execute(yardStage,'document.querySelector("#travel-status").textContent').catch(() => '');
        if (failure && !['正在加载新取景…','本轮对白尚未结束'].includes(failure)) throw Error(failure);
      }
      return yardStage.isDestroyed() && stageWindow()?.isVisible();
    },'进入休息室');
    const roomStage = stageWindow();
    check('进屋没雨线，示例角色仍是湿身',await surface(roomStage,'wet')&&await execute(roomStage,'document.getElementById("stage-rain").hidden'));
    fs.writeFileSync(path.join(output,'rain-indoors.png'),(await roomStage.capturePage()).toPNG());
    const sheltered = await speak(roomStage,'坐下歇一歇。',bunji);
    check('室内对白区分屋外下雨和屋内湿身',sheltered.scene.conditions.weather==='rain'&&!sheltered.scene.conditions.rainReachesStage&&sheltered.scene.conditions.bodyState.surface==='wet');
    await execute(roomStage,`(() => {
      const select = document.getElementById('environment-select');
      select.value = ${JSON.stringify(rest.variants.find(variant => variant.id.endsWith('_hiru')).id)};
      select.dispatchEvent(new Event('change'));
    })()`);
    await until(() => service.active.backdrop.conditions.weather==='clear','屋外停雨');
    const dryWeather = await speak(roomStage,'天亮了。',bunji);
    check('停雨后模型仍收到示例角色湿身',dryWeather.scene.conditions.weather==='clear'&&dryWeather.scene.conditions.bodyState.surface==='wet');
    await until(() => execute(roomStage,'!!document.querySelector("#rain-action:enabled")'),'擦干按钮可操作');
    await execute(roomStage,'document.querySelector(".environment-menu:not(.travel-menu) summary").click(); document.querySelector("#rain-action").click()');
    await until(() => surface(roomStage,'dry'),'屋内擦干');
    const dry = await speak(roomStage,'好些了吗？',bunji);
    check('擦干才移除湿身图层，模型收到干爽',dry.scene.conditions.bodyState.surface==='dry'&&await execute(roomStage,'!document.querySelector(".rain-wet:not([hidden]),[data-rain-art=original]")'));
    void command(roomStage,'exit').catch(() => {});
    await until(() => !service.active,'退出雨天专项场景');
    if (process.argv.includes('--scenario-joint-probe')) {
      const parking = menu.find(view=>view.id==='genba/Background_genba_chushajou');
      const crew = parking.configurations.find(config=>config.ready&&config.roles.length>=2);
      assert.ok(crew,'缺少工地停车场双人配置');
      await click('#chat-open-scene-catalog');
      await until(()=>pickerWindow()?.isVisible(),'扩展雨景入口');
      const parkingPicker=pickerWindow(), ids=crew.roles.slice(0,2).map(role=>role.id);
      failure=null;
      void command(parkingPicker,'start',{id:crew.id,variant:rainy(parking),ids}).catch(error=>{if(!parkingPicker.isDestroyed())failure=error;});
      await until(()=>{if(failure)throw failure;return stageWindow()?.isVisible()&&service.active?.live;},'工地停车场双人雨景');
      const parkingStage=stageWindow(), target=ids.find(id=>id!==bunji), peer=ids.find(id=>id!==target);
      await command(parkingStage,'pause');
      await execute(parkingStage,"document.querySelector('.environment-menu:not(.travel-menu) summary').click()");
      const parkingButton=JSON.stringify(`.rain-row button[data-actor="${target}"]`);
      await until(()=>execute(parkingStage,`!!document.querySelector(${parkingButton} + ':enabled')`),'停车场天气操作可用',5000);
      await execute(parkingStage,`document.querySelector(${parkingButton}).click()`);
      await until(()=>execute(parkingStage,`document.querySelector('.actor[data-role="${target}"]').dataset.rainSurface==='wet'`),'另一角色在扩展取景淋湿');
      const parked=await speak(parkingStage,'大家歇一下。',target);
      check('扩展雨景按角色独立保留湿身并送入对白',parked.scene.conditions.bodyStates.some(body=>body.characterId===target&&body.surface==='wet')
        &&parked.scene.conditions.bodyStates.some(body=>body.characterId===peer&&body.surface==='dry'));
      void command(parkingStage,'exit').catch(()=>{});
      await until(()=>!service.active,'退出扩展雨景');
    }
  }
  await click('input[name="inline-chat-mode"][value="window"]');
  await chat('preferences',{windowSelection:[stays,leaves]});
  await until(() => js('!!document.querySelector("#chat-start:enabled")'),'纯文字聊天保持可启动');
  check('普通聊天依旧使用原入口',!await js('!!document.querySelector("#chat-open-scene-catalog")'));
}

module.exports = {run};
