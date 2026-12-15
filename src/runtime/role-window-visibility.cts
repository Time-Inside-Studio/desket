// @ts-nocheck — Window implementations share the desktop host contract.
function createRoleWindowVisibility({restoreAllowed=()=>true}={}){
  let snapshot=null;
  const valid=window=>window&&!window.isDestroyed();
  function hide(windows){
    if(snapshot)return [];
    snapshot=new Map();
    const failures=[];
    for(const window of windows){
      try{
        if(!valid(window)||snapshot.has(window))continue;
        const entry={visible:window.isVisible(),minimized:window.isMinimized()};
        snapshot.set(window,entry);
        if(entry.visible||entry.minimized)window.hide();
      }catch(error){failures.push(error);}
    }
    return failures;
  }
  function deferShow(window){
    if(snapshot&&valid(window))snapshot.set(window,{visible:true,minimized:false});
  }
  function restore(){
    const saved=snapshot;snapshot=null;
    if(!saved)return [];
    const failures=[];
    for(const [window,entry] of saved){
      try{
        if(!valid(window)||!restoreAllowed(window)||!entry.visible&&!entry.minimized)continue;
        window.showInactive();if(entry.minimized)window.minimize();
      }catch(error){failures.push(error);}
    }
    return failures;
  }
  return {hide,deferShow,restore,active:()=>snapshot!==null};
}
module.exports={createRoleWindowVisibility};
