// Resolve feature objects on every access, so stopped services are not retained.
function createLibraryHandles(get){
  const unavailable=()=>{throw Error('请先在插件启用“角色与素材库”');};
  const empty={items:[],extensions:[],errors:[],error:'角色与素材库已停用，可到插件启用。',activeId:null,activeVersion:null};
  const library=new Proxy({}, {get(_target,key){
    const service=get()?.library;
    if(service){const value=service[key];return typeof value==='function'?value.bind(service):value;}
    if(key==='view')return ()=>structuredClone(empty);if(key==='builtin')return null;if(key==='previews')return new Map();return unavailable;
  }});
  const content=new Proxy({}, {get(_target,key){
    const service=get()?.content;if(service){const value=service[key];return typeof value==='function'?value.bind(service):value;}
    if(key==='decorate')return view=>({...view,groups:[]});if(key==='view')return ()=>({disabled:true,groups:[],roles:[],items:[]});return unavailable;
  }});
  return {library,content};
}
module.exports={createLibraryHandles};
