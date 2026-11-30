// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-useless-escape */
/* Called by verify_ui.cjs with its isolated profile and local companion store. */
module.exports=async function verifyPanelNavigation({panel,companion,js,wait,delay,check,shot}){
  const Events=require('../dist/runtime/important-events.cjs');
  panel.webContents.debugger.attach('1.3');
  const media=value=>panel.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value}]});
  await media('reduce');
  const navState=`(()=>{
    const n=document.getElementById('panel-nav'),r=n.getBoundingClientRect();
    const header=document.querySelector('body>aside');
    const boxes=[...header.querySelectorAll('.brand,.side-bottom')].map(e=>e.getBoundingClientRect());
    return {overflow:n.scrollWidth>n.clientWidth+1,left:n.scrollLeft,max:n.scrollWidth-n.clientWidth,
      prevHidden:document.getElementById('panel-nav-prev').hidden,nextHidden:document.getElementById('panel-nav-next').hidden,
      prevDisabled:document.getElementById('panel-nav-prev').disabled,nextDisabled:document.getElementById('panel-nav-next').disabled,
      shellFits:r.left>=0&&r.right<=innerWidth,bodyFits:document.documentElement.scrollWidth<=innerWidth,
      fixedVisible:boxes.every(b=>b.width>0&&b.left>=0&&b.right<=innerWidth)};
  })()`;
  for(const width of [760,980,1280])for(const zoom of [1,1.25,1.5]){
    panel.setSize(width,780);panel.webContents.setZoomFactor(zoom);await delay(150);
    const label='navigation '+width+' at '+zoom;
    let state=await js(panel,navState);
    check(label+' confines overflow and preserves brand/status',state.shellFits&&state.bodyFits&&state.fixedVisible);
    check(label+' shows arrows only for overflow',state.prevHidden===!state.overflow&&state.nextHidden===!state.overflow);
    if(state.overflow){
      await js(panel,"document.getElementById('panel-nav').scrollLeft=0");await delay(60);
      check(label+' disables left arrow at start',(await js(panel,navState)).prevDisabled);
      await js(panel,"document.getElementById('panel-nav-next').click()");await delay(60);
      check(label+' right arrow scrolls',(await js(panel,navState)).left>0);
      await js(panel,"document.getElementById('panel-nav-prev').click()");await delay(60);
      check(label+' left arrow returns to start',(await js(panel,navState)).left<=1);
      check(label+' converts vertical wheel to horizontal',await js(panel,`(()=>{
        const n=document.getElementById('panel-nav');
        const wheel=new WheelEvent('wheel',{deltaY:90,bubbles:true,cancelable:true});
        n.dispatchEvent(wheel);return wheel.defaultPrevented&&n.scrollLeft>0;
      })()`));
      await js(panel,"(()=>{const n=document.getElementById('panel-nav');n.scrollLeft=n.scrollWidth;})()");await delay(60);
      check(label+' disables right arrow at end',(await js(panel,navState)).nextDisabled);
      check(label+' lets the page scroll past the navigation boundary',await js(panel,`(()=>{
        const wheel=new WheelEvent('wheel',{deltaY:90,cancelable:true});
        document.getElementById('panel-nav').dispatchEvent(wheel);return !wheel.defaultPrevented;
      })()`));
    }else{
      check(label+' does not intercept wheel when everything fits',await js(panel,`(()=>{
        const wheel=new WheelEvent('wheel',{deltaY:90,cancelable:true});
        document.getElementById('panel-nav').dispatchEvent(wheel);return !wheel.defaultPrevented;
      })()`));
    }
    for(const selector of ['[data-tab=companion]','[data-tab=interaction]','[data-tab=library]','[data-tab=chat]','[data-tab=workshop]','[data-tab=settings]','#memory-nav','[data-tab=bunji]','[data-tab=logs]']){
      // Hidden offscreen windows do not emit native focus events, so dispatch the keyboard-focus notification.
      await js(panel,`(()=>{const button=document.querySelector('#panel-nav ${selector}');button.focus();button.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));})()`);await delay(60);
      const focused=await js(panel,`(()=>{
        const button=document.activeElement,r=button.getBoundingClientRect(),n=document.getElementById('panel-nav').getBoundingClientRect();
        return {matches:button.matches(${JSON.stringify(selector)}),left:r.left,right:r.right,navLeft:n.left,navRight:n.right,scrollWidth:button.scrollWidth,clientWidth:button.clientWidth};
      })()`);
      const fits=focused.matches&&focused.left>=focused.navLeft-1&&focused.right<=focused.navRight+1&&focused.scrollWidth<=focused.clientWidth+1;
      if(!fits)console.error('Focused navigation bounds:',focused);
      check(label+' can focus '+selector,fits);
    }
  }
  panel.webContents.setZoomFactor(1);panel.setSize(980,780);
  await js(panel,"document.activeElement.blur();document.querySelector('[data-tab=companion]').click()");await delay(100);
  check('changing pages reveals the active navigation item',await js(panel,`(()=>{
    const r=document.querySelector('#panel-nav .active').getBoundingClientRect(),n=document.getElementById('panel-nav').getBoundingClientRect();
    return r.left>=n.left-1&&r.right<=n.right+1;
  })()`));
  await shot(panel,'navigation-overflow');

  const candidate=Events.event({title:'待确认生日（导航隔离测试）',when:'2027-11-02T09:00',annual:true},{},false);
  companion.change(d=>d.events.push(candidate));
  for(const page of ['companion','interaction','library','chat','workshop','settings','bunji','logs']){
    await js(panel,`document.querySelector('#panel-nav [data-tab=${page}]').click();document.getElementById('event-options').open=false;document.querySelector('.memory-jump a[href=\"#event-section\"]').click()`);
    await wait(panel,"document.activeElement.id==='event-section'");await delay(100);
    check('event shortcut opens and locates events from '+page,await js(panel,`(()=>{
      const e=document.getElementById('event-section'),r=e.getBoundingClientRect(),h=document.querySelector('body>aside').getBoundingClientRect();
      return !document.getElementById('memory').hidden&&document.getElementById('event-options').open&&r.top>=h.bottom-1&&r.top<innerHeight&&document.querySelectorAll('#panel-nav .active').length===1&&document.querySelector('#panel-nav .active').dataset.tab==='memory';
    })()`));
  }
  await wait(panel,"document.getElementById('event-items').textContent.includes('待确认生日（导航隔离测试）')");
  check('event list exposes enabled and unconfirmed items',await js(panel,"document.getElementById('event-items').textContent.includes('已启用')&&document.getElementById('event-items').textContent.includes('待确认')"));
  await shot(panel,'important-events-shortcut');
  await js(panel,"(()=>{const n=document.getElementById('panel-nav');n.scrollLeft=n.scrollWidth;})()");await delay(60);
  await shot(panel,'important-events-entry');
  await js(panel,"[...document.querySelectorAll('#event-items button')].find(b=>b.textContent==='查看并确认').click()");
  await wait(panel,"document.getElementById('event-add').elements.id.value!==''");
  await js(panel,"document.getElementById('event-add').requestSubmit()");
  await wait(panel,"document.getElementById('event-add').elements.id.value===''");
  check('existing confirmation saves and enables the candidate',companion.store.data.events.find(e=>e.id===candidate.id)?.confirmed&&companion.store.data.events.find(e=>e.id===candidate.id)?.enabled);
  await js(panel,`[...document.querySelectorAll('#event-items>div')].find(e=>e.textContent.includes('待确认生日（导航隔离测试）')).querySelector('button').click();document.getElementById('event-add').elements.title.value='编辑后的生日（导航隔离测试）';document.getElementById('event-add').requestSubmit()`);
  await wait(panel,"document.getElementById('event-items').textContent.includes('编辑后的生日（导航隔离测试）')");
  check('existing event editing still saves',companion.store.data.events.find(e=>e.id===candidate.id)?.title==='编辑后的生日（导航隔离测试）');
  await companion.command('event:delete',{id:candidate.id});

  // Temporarily detach only the fixture DOM to exercise deferred mounting and failure feedback.
  await js(panel,"window.__detachedEvents=document.getElementById('event-section');window.__eventsParent=window.__detachedEvents.parentNode;window.__detachedEvents.remove();document.querySelector('.memory-jump a[href=\"#event-section\"]').click();setTimeout(()=>window.__eventsParent.append(window.__detachedEvents),150)");
  await wait(panel,"document.activeElement.id==='event-section'");
  check('shortcut waits for delayed event mounting',true);
  const missingAt=Date.now();
  await js(panel,"window.__detachedEvents.remove();document.querySelector('.memory-jump a[href=\"#event-section\"]').click()");
  await wait(panel,"!document.getElementById('toast').hidden&&document.getElementById('toast').textContent.includes('设置区域未能加载')");
  check('missing event area reports an error within the bounded wait',Date.now()-missingAt<3500);
  await js(panel,"document.querySelector('.memory-jump a[href=\"#event-section\"]').click();document.querySelector('#panel-nav [data-tab=companion]').click();setTimeout(()=>window.__eventsParent.append(window.__detachedEvents),100)");
  await delay(250);
  check('leaving settings cancels pending event navigation',await js(panel,"!document.getElementById('companion').hidden&&document.activeElement.id!=='event-section'"));
  await js(panel,"delete window.__detachedEvents;delete window.__eventsParent");
  await media('no-preference');
  await js(panel,"document.getElementById('panel-nav').scrollLeft=0;document.getElementById('panel-nav-next').click()");
  await wait(panel,"document.getElementById('panel-nav').scrollLeft>0");
  check('normal motion supports animated arrow scrolling',true);
  panel.webContents.debugger.detach();
  await js(panel,"document.querySelector('#panel-nav [data-tab=settings]').click();scrollTo(0,0)");
  check('navigation does not issue model requests',companion.jobs.size===0);
};
