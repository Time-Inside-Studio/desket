'use strict';

const {BrowserWindow}=require('desket-host');
const fs=require('node:fs'),path=require('node:path');

async function run({check,until,controller,directory,calls,output}){
  const role=directory.rows('window').find(row=>row.characterId==='example-work.bunji');
  const started=await controller.start({characterId:role.characterId,version:role.version});
  if(started.error)throw Error(started.error);
  const find=file=>BrowserWindow.getAllWindows().find(window=>window.webContents.getURL().split('?')[0].endsWith('/'+file));
  const js=(file,code)=>find(file)?.webContents.executeJavaScript(code);
  const visible=(file,ready)=>until(()=>find(file)?.isVisible()&&js(file,ready),file,12000);
  const outfit=target=>js('pet.html',`bunji.get().then(state=>state.desktopAppearance?.settings.outfit===${JSON.stringify(target)})`);
  const pending=()=>js('pet.html','bunji.get().then(state=>state.busy)');
  await visible('pet.html','!!window.desket');
  await js('pet.html','bunji.openMini()');
  await visible('mini.html','window.__miniReady===true');
  const baseline=calls.length;
  await js('mini.html','document.querySelector(".chat-wardrobe-toggle").click()');
  check('桌面短聊显示可用衣装，选择前不发请求',await js('mini.html','!!document.querySelector("#chat-wardrobe-picker:not([hidden]) button:enabled")')&&calls.length===baseline);
  fs.writeFileSync(path.join(output,'mini-wardrobe.png'),(await find('mini.html').capturePage()).toPNG());
  await js('mini.html','[...document.querySelectorAll("#chat-wardrobe-picker button")].find(button=>button.textContent==="私服").click()');
  check('衣橱按钮只填入请求，发送仍由用户决定',await js('mini.html','document.querySelector("#message").value.trim()==="换上@私服"')&&calls.length===baseline);
  await js('mini.html','document.querySelector("#form").requestSubmit()');
  const waitOutfit=async(file,target,label)=>{
    try{await until(()=>outfit(target),label,16000);}
    catch(error){throw Error(`${label}，窗口状态：${await js(file,'document.querySelector("#status").textContent')||'无提示'}`,{cause:error});}
  };
  await waitOutfit('mini.html','casual','短聊换成私服并完成实际画面回执');
  await until(async()=>!await pending(),'短聊完成');
  check('短聊受控模型确认后才换上私服',await outfit('casual'));
  await js('mini.html','bunji.closeMini()');
  await js('pet.html','bunji.openLongChat()');
  await visible('long-chat.html','window.__longChatReady===true');
  await js('long-chat.html','const box=document.querySelector("#message");box.focus();box.value="换上@西";box.setSelectionRange(box.value.length,box.value.length);box.dispatchEvent(new Event("input",{bubbles:true}));void 0');
  check('完整私聊输入 @ 后按关键字筛衣装',await js('long-chat.html','document.querySelector("#chat-wardrobe-picker:not([hidden])").textContent==="西装"'));
  fs.writeFileSync(path.join(output,'long-chat-wardrobe.png'),(await find('long-chat.html').capturePage()).toPNG());
  await js('long-chat.html','document.querySelector("#message").value="不要穿工作服了，换上西装";document.querySelector("#form").requestSubmit()');
  await waitOutfit('long-chat.html','suit','完整私聊换成西装并完成实际画面回执');
  check('完整私聊只执行肯定的换装请求',await outfit('suit'));
}

module.exports={run};
