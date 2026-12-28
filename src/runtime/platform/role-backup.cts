const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { readPocketData, preparePocketWrite } = require('./pocket-data.cjs');
const { roleBackup, backupLimits, backupKinds } = require('./portable-profile.cjs');

// A role spans SQLite and a few existing file-backed settings. Keep byte-for-byte originals
// until the transaction has committed. Never put local settings files in the portable archive.
function rollbackFiles(root) {
  const files = ['profile-settings.json', 'state.json', 'companion.json', 'worldbook.json'].flatMap(name => [name, name+'.bak']);
  const originals = files.map(name => {
    const file = path.join(root,name);
    const stat = fs.lstatSync(file,{throwIfNoEntry:false});
    if (stat && !stat.isFile()) throw Error('backup-invalid-target');
    return {file, bytes:stat?fs.readFileSync(file):null};
  });
  return () => {
    const errors = [];
    for (const {file,bytes} of originals) {
      try {
        if (!bytes) { if(fs.existsSync(file))fs.unlinkSync(file);continue; }
        if(fs.existsSync(file) && fs.readFileSync(file).equals(bytes))continue;
        const temp=file+'.'+randomUUID()+'.tmp';
        fs.writeFileSync(temp,bytes,{flag:'wx',mode:0o600});
        fs.renameSync(temp,file);
      } catch (error) {errors.push(error);}
    }
    if(errors.length)throw Error('backup-rollback-failed');
  };
}

function createRoleBackup(repo, manifest, version, store) {
  const scope = kind => ({characterId:manifest.characterId, version, kind});
  const liveRole = () => repo.getLive(manifest.characterId, version);
  function capture() {
    liveRole()?.checkChatWrite();
    const current = store(), list = current.list();
    let size=0;
    const sessions = list.sessions.map(info=>{
      const messages=[];
      let cursor=0;
      while(true){
        const rows=current.exportBatch(info.id,cursor);
        if(!rows.length)break;
        for(const row of rows){
          size+=Buffer.byteLength(row.payload_json);
          if(size>2*backupLimits.bytes)throw Error('backup-size');
          messages.push(JSON.parse(row.payload_json));
          cursor=row.position;
        }
      }
      return {info,messages};
    });
    const profile=Object.fromEntries(backupKinds.map(kind=>[kind,readPocketData(repo,scope(kind)).value]));
    const file=JSON.stringify(roleBackup({format:'desket.role', version:1, characterId:manifest.characterId,
      packageVersion:manifest.packageVersion, createdAt:Date.now(), activeSessionId:list.activeSessionId, sessions, profile},manifest));
    if(Buffer.byteLength(file)>backupLimits.bytes)throw Error('backup-size');
    return file;
  }
  function prepare(raw) {
    const value=roleBackup(raw,manifest);
    const revisions = new Map(backupKinds.map(kind=>[kind,readPocketData(repo,scope(kind)).revision]));
    const active = store().list();
    return {count:value.sessions.length, memories:value.profile.memories.rows.length, events:value.profile.events.rows.length,
      apply() {
        const current=store(), live=liveRole();
        live?.checkChatWrite();
        if(JSON.stringify(active)!==JSON.stringify(current.list()))throw Error('backup-stale');
        for(const [kind,revision] of revisions) {
          if(readPocketData(repo,scope(kind)).revision!==revision)throw Error('backup-stale');
        }
        const context=repo.context(manifest.characterId,version);
        try {
          // A portable role never contains bot messages. Refuse to erase local bot history.
          if(repo.database.db.query("SELECT 1 FROM messages JOIN sessions USING(session_key) WHERE profile_id=? AND json_extract(payload_json,'$.channel')='qq' LIMIT 1").get(context.profile.profileId))throw Error('backup-local-qq');
          const undo=rollbackFiles(context.dataRoot);
          const companion=live?.pocketStore(), state=live?.pocketState();
          const previous=companion?.data, revision=companion?.revision;
          const oldState=state && {...state};
          try {
            repo.database.immediateTransaction(()=>{
              current.replaceChats(value.sessions,value.activeSessionId);
              for(const kind of ['worldbook','events','memories','care','wardrobe','preferences']){
                const target=scope(kind);
                // Wardrobe and preferences share a revisioned file. Re-read it after our own write.
                const {revision}=readPocketData(repo,target);
                preparePocketWrite(repo,target,value.profile[kind],revision).apply();
              }
              if(state){
                state.settings={...state.settings,...value.profile.wardrobe};
                state.character={...state.character,...value.profile.preferences};
              }
            });
          }catch(error){
            if(state)Object.assign(state,oldState);
            if(companion){companion.data=previous;companion.revision=revision;companion.searchIndex.sync(previous.memories);}
            undo();
            live?.refreshMemories();
            throw error;
          }
        }finally{context.dispose();}
      }};
  }
  return {capture,prepare};
}
module.exports={createRoleBackup};
