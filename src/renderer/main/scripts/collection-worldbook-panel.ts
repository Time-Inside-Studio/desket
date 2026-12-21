// @ts-nocheck — Legacy browser script or shared CommonJS module.
(() => {
  'use strict';

  const tr = (value, values = {}, language) => typeof value === 'function' ? window.settingsTranslate?.(value, values, language) ?? '' : String(value ?? '');
  const origins={'original-reviewed':(($) => $['settings-original-work-reviewed']),package:(($) => $['settings-package-author-data']),'user-override':(($) => $['settings-personal-edit']),'user-edited':(($) => $['settings-personal-extension'])};
  const reasons={always:(($) => $['settings-core-always-on']),keyword:(($) => $['settings-keyword-matched']),unmatched:(($) => $['settings-no-match-this-turn']),budget:(($) => $['settings-over-the-limit-entire-entry-skipped']),disabled:(($) => $['settings-entry-disabled']),'personal-disabled':(($) => $['settings-personal-worldbook-disabled']),conflict:(($) => $['settings-base-changed-review-needed']),'other-group':(($) => $['settings-not-in-this-collection']),'book-disabled':(($) => $['settings-collection-disabled']),duplicate:(($) => $['settings-duplicate-content-merged']),'pending-review':(($) => $['settings-pending-review-not-included']),timeline:($) => $['settings-worldbook-outside-timeline']};
  const entrySpecs={
    title:{label:(($) => $['settings-title']),maxLength:100},content:{label:(($) => $['settings-text']),type:'textarea',max:6000},scope:{label:(($) => $['settings-scope']),maxLength:500},
    tier:{label:(($) => $['settings-inclusion-method']),type:'select',options:{core:(($) => $['settings-core-always-on']),keyword:(($) => $['settings-keyword-match'])}},
    keywords:{label:(($) => $['settings-keywords-comma-separated']),maxLength:2700},priority:{label:(($) => $['settings-priority']),type:'number',min:-100,max:100},spoiler:{label:(($) => $['settings-story-entry']),type:'boolean'},
  };
  const entryData=row=>({id:row.id,...Object.fromEntries(Object.keys(entrySpecs).map(key=>[key,row[key]]))});

  function create({initial,field,note,dynamicNote,group,button,call,run,ask,status,identity,refresh,dirty,publish,resetPreview}){
    let state=structuredClone(initial),selected=state.rows[0]?.id,showPlot=false,changes=[],settings,edit;
    let fieldVersion=0;
    const message=note('',{style:'help'}),sources=note('',{pre:true});
    const configuration=group('plain',[],{id:'collection-book-settings'});
    const editor=group('plain',[],{id:'collection-book-editor'});
    const entries=field('collection-book-list',{label:(($) => $['settings-collection-worldbook-entries']),type:'select',options:{}},undefined,{
      elementId:'collection-book-list',
      formatOption(id,label,t){const row=state.rows.find(item=>item.id===id);return row?(row.disabled?t((($) => $['settings-entry-disabled-tag']))+' ':'')+(row.conflict?t((($) => $['settings-review-needed']))+' ':'')+row.title+' · '+t(origins[row.origin]||(($) => $['settings-personal-extension'])):label;},
      onChange(id){
        capture();
        showEntry(state.rows.find(row=>row.id===id));
        publish();
      },
    });
    const add=button((($) => $['settings-add-personal-collection-extension']),()=>{
      capture();
      const row={id:'local-'+crypto.randomUUID(),title:'新个人扩展',content:'',scope:'集合个人扩展',tier:'keyword',keywords:[],priority:0,spoiler:false,sourceCount:0,origin:'user-edited',disabled:false};
      state.rows.push(row);
      changes.push({action:'edit',value:{entry:entryData(row)}});
      showEntry(row);
      list();
      publish();
    },{id:'collection-book-add'});
    const backup=[['collection-book-export',(($) => $['settings-export-collection-backup'])],['collection-book-import-preview',(($) => $['settings-restore-collection-backup'])]].map(([command,title])=>button(title,()=>run(async()=>{
      if(dirty())throw Error(tr(($) => $['settings-save-or-discard-the-current-section-draft-before-working-with-the-collection-backup']));
      const value=await call(command,identity());
      if(value.cancelled)return;
      if(command==='collection-book-export'){status(tr(($) => $['settings-collection-backup-exported']));return;}
      if(!await ask(tr(($) => $['settings-restoring-the-collection-backup-replaces-its-personal-overrides-and-extensions-entries-awaiting-review-for-every-character-in-the-collection-continue'],{entries:value.entries,conflicts:value.conflicts})))return;
      await call('collection-book-import-apply',{...identity(),token:value.token,baseVersion:state.baseVersion});
      await refresh();
      status(tr(($) => $['settings-collection-worldbook-restored-it-applies-to-the-next-new-request']));
    })));
    const view=group('purpose-card',[
      configuration,
      group('actions', [add,...backup,button((($) => $['settings-toggle-story-entries']),()=>run(async()=>{
        if(dirty())throw Error(tr(($) => $['settings-save-the-current-draft-before-changing-the-display']));
        const next=!showPlot;
        const value=await call('collection-book-get',{...identity(),spoilers:next});
        showPlot=next;
        state=value;changes=[];selected=state.rows[0]?.id;
        configure();
        showEntry(state.rows[0]);
        list();
        message.text=showPlot?(($) => $['settings-showing-story-entries']):(($) => $['settings-story-entries-hidden']);message.localized=true;
        resetPreview();
      }),{compact:true})]),
      entries,message,editor,sources,
    ],{
      id:'collection-worldbook',
      icon:'library',
      title:(($) => $['settings-shared-collection-worldbook']),
      subtitle:(($) => $['settings-shared-by-all-characters-in-this-collection-core-always-on-entries-have-priority-followed-by-personal-entries-then-shared-details-matched-by-the-current-input-the-total-limit-uses-the-personal-worldbook-budget-below']),
      localizeTitle:true,
    });

    function configure(){
      settings={
        displayName:field('collection-book-name',{label:(($) => $['settings-collection-display-name']),maxLength:60},state.workspace.displayName),
        enabled:field('collection-book-enabled',{label:(($) => $['settings-enable-collection-worldbook']),type:'boolean'},state.workspace.enabled),
        spoilers:field('collection-book-spoilers',{label:(($) => $['settings-allow-story-entries-in-conversations-separate-setting']),type:'boolean'},state.workspace.spoilers),
      };
      const version=++fieldVersion;
      for(const input of Object.values(settings))input.revision=version;
      configuration.blocks=Object.values(settings);
      entries.disabled=add.disabled=Boolean(state.recovery);
    }
    function list(){
      entries.options=Object.fromEntries(state.rows.map(row=>[row.id,(row.disabled?'[停用] ':'')+(row.conflict?'[待复核] ':'')+row.title+' · '+row.origin]));
      entries.value=selected||'';
      entries.revision++;
    }
    function capture(){
      if(!edit)return;
      const value={id:edit.original.id,...Object.fromEntries(Object.entries(edit.inputs).map(([key,input])=>[key,key==='keywords'?input.value.split(/[,，、\n]/).map(word=>word.trim()).filter(Boolean):input.value]))};
      if(JSON.stringify(value)===JSON.stringify(edit.original))return;
      const pending=changes.find(change=>change.action==='edit'&&change.value.entry.id===value.id);
      if(pending)pending.value.entry=value;
      else changes.push({action:'edit',value:{entry:value}});
      const row=state.rows.find(item=>item.id===value.id);
      if(row)Object.assign(row,value);
      edit.original=structuredClone(value);
    }
    function showEntry(row){
      editor.blocks=[];
      sources.text='';sources.format=undefined;
      edit=null;
      if(!row||state.recovery)return;
      selected=row.id;
      const inputs=Object.fromEntries(Object.entries(entrySpecs).map(([key,spec])=>[key,field('collection-entry-'+key,spec,key==='keywords'?row.keywords.join(', '):row[key],{disabled:row.conflict,revision:++fieldVersion})]));
      if(!row.conflict)edit={original:entryData(row),inputs};
      const actions=[];
      function addAction(title,kind,value,update){
        actions.push(button(title,()=>{
          capture();changes.push({action:kind,value});
          message.text=(($) => $['settings-added-to-the-draft-save-this-section-to-apply']);message.localized=true;
          update();
          list();
          publish();
        }));
      }
      if(!row.conflict)addAction(row.disabled?(($) => $['settings-enable-entry']):(($) => $['settings-disable-entry']),'toggle',{id:row.id,disabled:!row.disabled},()=>{row.disabled=!row.disabled;showEntry(row);});
      if(row.hasOverride||row.origin==='user-edited'||row.conflict)addAction(row.origin==='user-edited'?(($) => $['settings-delete-extension']):(($) => $['settings-remove-personal-override']),'reset',{id:row.id},()=>{
        state.rows=state.rows.filter(item=>item.id!==row.id);selected=state.rows[0]?.id;showEntry(state.rows[0]);
      });
      if(row.conflict&&!row.removed)addAction((($) => $['settings-reviewed-keep-changes']),'accept',{id:row.id},()=>{row.conflict=false;showEntry(row);});
      if(row.sourceCount)actions.push(button((($) => $['settings-view-source-location']),()=>run(async()=>{
        const value=await call('collection-book-sources',{...identity(),id:row.id,spoilers:showPlot});
        if(selected===row.id)sources.format=t=>value.sources.map(source=>Array.isArray(source.csvRows)?t((($) => $['settings-csv-rows']),{id:source.id,file:source.file,rows:source.csvRows.join('、')}):[source.title,source.text].filter(Boolean).join('\n')).join('\n')+'\n'+t(value.sourceType==='package'?(($) => $['settings-source-by-package-author']):(($) => $['settings-reviewed-source-note']));
      }),{compact:true}));
      editor.blocks=[
        dynamicNote(t=>t((($) => $['settings-sources']),{origin:t(origins[row.origin]||(($) => $['settings-personal-extension'])),state:t(row.conflict?(($) => $['settings-base-changed-changes-kept-for-review']):row.disabled?(($) => $['settings-disabled']):(($) => $['settings-available'])),count:row.sourceCount}),{style:'help'}),
        ...Object.values(inputs),group('actions',actions),
      ];
    }
    configure();
    showEntry(state.rows[0]);
    list();
    if(state.recovery)message.format=t=>t((($) => $['settings-you-can-restore-from-a-collection-backup']),{error:state.errorNote});
    return {
      view,
      read(){
        capture();
        const next=Object.fromEntries(Object.entries(settings).map(([key,input])=>[key,input.value]));
        const prior={displayName:state.workspace.displayName,enabled:state.workspace.enabled,spoilers:state.workspace.spoilers};
        const pending=JSON.stringify(next)===JSON.stringify(prior)?changes:[{action:'settings',value:next},...changes];
        return pending.length?{revision:state.revision,baseVersion:state.baseVersion,actions:pending}:null;
      },
      commit(value){state.revision=value.revision;state.baseVersion=value.baseVersion;state.workspace=value.workspace;changes=[];},
    };
  }

  window.CollectionWorldbookPanel={reasons,create};
})();
