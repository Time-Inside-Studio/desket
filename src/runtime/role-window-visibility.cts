function createRoleWindowVisibility({restoreAllowed=(_window:unknown)=>true}={}){
  let snapshot=null;
  const valid=window=>window&&!window.isDestroyed();
  function hide(windows){
    if(snapshot)return [];
    snapshot=new Map();
    const failures=[];
    for(const window of windows){
      try{
        if(!valid(window)||snapshot.has(window))continue;
        // A closed-to-hide chat can still report minimized. Only restore windows we hid.
        if(!window.isVisible())continue;
        snapshot.set(window,{minimized:window.isMinimized()});
        window.hide();
      }catch(error){failures.push(error);}
    }
    return failures;
  }
  function deferShow(window){
    if(snapshot&&valid(window)&&!snapshot.has(window))snapshot.set(window,{minimized:false});
  }
  function restore(){
    const saved=snapshot;snapshot=null;
    if(!saved)return [];
    const failures=[];
    for(const [window,entry] of saved){
      try{
        if(!valid(window)||!restoreAllowed(window))continue;
        if(entry.minimized)window.showMinimizedInactive();
        else window.showInactive();
      }catch(error){failures.push(error);}
    }
    return failures;
  }
  return {hide,deferShow,forget:window=>snapshot?.delete(window),restore,active:()=>snapshot!==null};
}
module.exports={createRoleWindowVisibility};
