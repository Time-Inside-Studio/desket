class StateTransport{
  private readonly versions = new WeakMap<object, number>();
  packet(owner,state){
    const packet={...state},revision=state.appearanceEdits?.revision;
    if(revision!==undefined&&this.versions.get(owner)===revision)delete packet.appearanceEdits;
    else if(revision!==undefined)this.versions.set(owner,revision);
    return packet;
  }
}
module.exports={StateTransport};
