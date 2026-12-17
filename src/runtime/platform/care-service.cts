interface CareState {
  hunger: number;
  energy: number;
  cleanliness: number;
  lastUpdated: number;
  interactions: Record<string, number | undefined>;
  settings: { careMode: string };
}

interface CareContext {
  owner?: string | null;
  advance(state: CareState, now: number, offline: boolean, sleeping: ((state: CareState, cursor: number) => boolean) | undefined): CareState;
  ready(...args: unknown[]): string;
  apply(...args: unknown[]): unknown;
  dispose(): void;
}

interface CareRuntime {
  create(options: { state: () => CareState | null; save?: () => void; sleeping: (state: CareState, cursor: number) => boolean; clock: () => number }): CareContext;
}

interface CareHandleOptions {
  epoch?: () => number;
  state?: () => CareState | null;
  save?: () => void;
  sleeping?: (state: CareState, cursor: number) => boolean;
  signal?: AbortSignal;
  clock?: () => number;
}

function createCareHandle(getService: () => CareRuntime | null | undefined, {epoch=()=>0,state=()=>null,save=()=>{},sleeping=()=>false,signal,clock=Date.now}: CareHandleOptions = {}){
  let source: CareRuntime | null | undefined=null,current: CareContext | null=null,disposed=false,anchor=0;const contexts=new Set<CareContext>();
  function resolve(){
    if(disposed||signal?.aborted)return null;
    const next=getService();
    if(next!==source){source=next;current=null;anchor=next?Math.max(clock(),epoch()||0):0;}
    if(!next)return null;
    if(!current){current=next.create({state,save,sleeping,clock});contexts.add(current);}
    return current;
  }
  // Initial loading must honor the persisted resume boundary, without dropping
  // ordinary offline advancement each time a process is started.
  source=getService();anchor=epoch()||0;
  const handle={get enabled(){return !!resolve();},get owner(){return resolve()?.owner||null;},
    status(s: CareState,cooldowns: Record<string, number>={},now=clock()){
      return {enabled:handle.enabled,owner:handle.owner,hunger:s.hunger,energy:s.energy,cleanliness:s.cleanliness,careMode:s.settings.careMode,
        cooldowns:Object.fromEntries(Object.entries({...cooldowns,feed:60000,pet:10000,play:60000}).map(([key,ms])=>[key,Math.max(0,ms-(now-(s.interactions[key]??-Infinity)))]))};
    },
    advance(s: CareState,now: number,offline: boolean,sleep: CareHandleOptions['sleeping']){const service=resolve();if(service){s.lastUpdated=Math.max(s.lastUpdated,Math.min(now,anchor));service.advance(s,now,offline,sleep);}else s.lastUpdated=now;return s;},
    ready:(...args: unknown[])=>resolve()?.ready(...args)||'',
    apply(...args: unknown[]){const service=resolve();if(!service)return false;service.apply(...args);return true;},
    refresh(){resolve();},dispose(){disposed=true;for(const context of contexts)context.dispose();contexts.clear();current=source=null;}
  };return Object.freeze(handle);
}
module.exports={createCareHandle};
