// @ts-nocheck — Legacy browser script or shared CommonJS module.
(()=>{
 'use strict';
 if(window.__badgeDrawerAnimation)return;
 const actions=document.querySelector('#actions'),badge=document.querySelector('#badge');
 const buttons=Array.from(actions.querySelectorAll('button')),motion=matchMedia('(prefers-reduced-motion: reduce)');
 let last=null,layout=null,revision=0,timer,frame,closing=false;
 const diagnostic=window.__badgeDrawerAnimation={version:'20261114-r2',phase:'closed',targetExpanded:false,reducedMotion:motion.matches};
 const setPhase=phase=>{diagnostic.phase=phase;};
 function geometry(value){
  const center={x:value.badge.x+value.badge.width/2,y:value.badge.y+value.badge.height/2};
  buttons.forEach((el,i)=>{
   const r=value.buttons[i];
   // Motion stays within the final button's native hit rectangle.
   el.style.setProperty('--fold-x',Math.sign(center.x-r.x-r.width/2)*Math.min(10,r.width*.18)+'px');
   el.style.setProperty('--fold-y',Math.sign(center.y-r.y-r.height/2)*Math.min(6,r.height*.16)+'px');
   el.style.setProperty('--enter-delay',i*18+'ms');el.style.setProperty('--exit-delay',(buttons.length-1-i)*12+'ms');
  });
 }
 function show(value){
  layout=value;geometry(value);const expanded=!!value.expanded;
  diagnostic.targetExpanded=expanded;diagnostic.reducedMotion=motion.matches;
  badge.setAttribute('aria-expanded',String(expanded));actions.inert=!expanded;
  if(last===expanded){actions.hidden=!expanded&&!closing;return;}
  const initial=last===null;last=expanded;const token=++revision;
  clearTimeout(timer);cancelAnimationFrame(frame);
  if(expanded){
   closing=false;actions.hidden=false;actions.classList.remove('drawer-closing');
   // Establish the folded frame before the first opening. Reversals use the
   // browser's current interpolated styles, so rapid toggles remain continuous.
   void actions.offsetWidth;
   setPhase(motion.matches?'open':'opening');
   frame=requestAnimationFrame(()=>{if(token===revision&&last)actions.classList.add('drawer-open');});
   timer=setTimeout(()=>{if(token===revision&&last)setPhase('open');},motion.matches?0:310);
  }else if(initial||motion.matches){
   closing=false;actions.classList.remove('drawer-open','drawer-closing');actions.hidden=true;setPhase('closed');
  }else{
   closing=true;actions.hidden=false;actions.classList.add('drawer-closing');actions.classList.remove('drawer-open');setPhase('closing');
   timer=setTimeout(()=>{if(token!==revision||last)return;closing=false;actions.hidden=true;actions.classList.remove('drawer-closing');setPhase('closed');},200);
  }
 }
 window.desket.onToolbarLayout(show);
 // The original renderer updates labels and hidden state on state broadcasts.
 window.desket.onUpdate(()=>{if(layout)show(layout);});
 motion.addEventListener('change',()=>{
  diagnostic.reducedMotion=motion.matches;
  if(!motion.matches)return;
  clearTimeout(timer);cancelAnimationFrame(frame);revision++;closing=false;
  actions.classList.toggle('drawer-open',!!last);actions.classList.remove('drawer-closing');actions.hidden=!last;setPhase(last?'open':'closed');
 });
 window.addEventListener('pagehide',()=>{clearTimeout(timer);cancelAnimationFrame(frame);});
 if(window.__toolbarLayout)show(window.__toolbarLayout);
})();
