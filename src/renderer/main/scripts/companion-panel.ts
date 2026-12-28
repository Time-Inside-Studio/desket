// @ts-nocheck — Legacy browser script or shared CommonJS module.
(async()=>{
  const api=window.desket;if(!api.companion)return;
  const tr = (value, values = {}) => typeof value === 'function' ? window.companionTranslate?.(value, values) ?? '' : String(value ?? '');
  const recall=text=>window.companionRecallLabel?.(text)||text;
  const host=document.getElementById('companion-options'),memoryHost=document.getElementById('memory-options'),eventHost=document.getElementById('event-options');
  if(!host||!memoryHost||!eventHost)return;
  const eventStatus=eventHost.querySelector('.section-operation-status');
  const sections=[host,memoryHost,eventHost],$=s=>sections.map(el=>el.querySelector(s)).find(Boolean),status=$('#companion-status'),routes=$('#companion-routes');let view=null,revision=-1,loading=false,memoryPage=0,retrySubmitting=false,discardSubmitting=false;
  const preview=$('#memory-preview');
  const previewForm=preview.querySelector('form'),previewStatus=preview.querySelector('[role=status]');let previewSerial=0,previewIdentity='',renderedPreview=null;
  const identity=d=>JSON.stringify([d?.memoryOwner,d?.memoryContext,d?.revision,d?.memoryEnabled]);
  function clearPreview(message=''){previewSerial++;previewIdentity='';renderedPreview=null;window.renderCompanionRecords.preview([]);previewStatus.textContent=message;previewForm.removeAttribute('aria-busy');previewForm.querySelector('[type=submit]').disabled=view?.memoryEnabled===false;}
  function paintPreview(result){
    const omitted=result.omitted.count+result.omitted.characters,reasons={'legacy-mode':(($) => $['companion-development-fallback-mode']),'index-unavailable':(($) => $['companion-index-unavailable']),'query-failed':(($) => $['companion-index-query-failed'])};
    previewStatus.textContent=[tr((($) => $['companion-selected-memories-totaling-characters']),{count:result.items.length,characters:result.characters}),omitted?tr((($) => $['companion-the-six-memory-1-200-character-limit-excluded-more-by-count-and-by-length']),{omitted,count:result.omitted.count,characters:result.omitted.characters}):'',result.fallback?tr((($) => $['companion-using-local-fallback-search']),{reason:reasons[result.fallback]?tr(reasons[result.fallback]):result.fallback}):'',!result.items.length?tr((($) => $['companion-no-relevant-or-pinned-memories'])):''].filter(Boolean).join(' ');
    window.renderCompanionRecords.preview(result.items.map(item=>({id:item.id,text:item.text,meta:[item.reasons.map(reason=>recall(reason.label)).join(' / '),item.categoryName?recall(item.categoryName):'',tr((($) => $['companion-source']),{source:item.sources.join(', ')||tr((($) => $['companion-not-recorded']))}),item.conflict?tr((($) => $['companion-possible-conflict-both-original-entries-are-kept-for-review-below'])):''].filter(Boolean).join(' / ')})));
  }
  previewForm.oninput=()=>clearPreview();previewForm.onreset=()=>clearPreview();
  previewForm.onsubmit=async e=>{
    e.preventDefault();clearPreview();const version=previewSerial,requestIdentity=identity(view),query=previewForm.elements.query.value;
    previewIdentity=requestIdentity;previewForm.setAttribute('aria-busy','true');previewForm.querySelector('[type=submit]').disabled=true;
    try{
      const result=await run('memory:preview',{query,memoryOwner:view?.memoryOwner,memoryContext:view?.memoryContext,revision:view?.revision});
      const fresh=await run('view');
      if(version!==previewSerial||query!==previewForm.elements.query.value)return;
      if(identity(fresh)!==requestIdentity||result.memoryOwner!==fresh.memoryOwner||result.memoryContext!==fresh.memoryContext||result.revision!==fresh.revision){clearPreview(tr((($) => $['companion-the-memory-or-character-changed-please-preview-again'])));paint(fresh);return;}
      paint(fresh);
      renderedPreview=result;paintPreview(result);
    }catch(error){if(version===previewSerial)clearPreview(error.message);}
    finally{if(version===previewSerial){previewForm.removeAttribute('aria-busy');previewForm.querySelector('[type=submit]').disabled=view?.memoryEnabled===false;}}
  };
  const search=$('#memory-search'),filter=$('#memory-filter');
  search.oninput=filter.onchange=()=>{memoryPage=0;if(view)paint(view);};
  function notice(text){status.textContent=text;for(const section of [memoryHost,eventHost])section.querySelector('.section-operation-status').textContent=text;}
  async function run(command,input){if(command.startsWith('memory:')||command.startsWith('route:')&&input?.role==='memory')input={...input,memoryOwner:input?.memoryOwner??view?.memoryOwner};const result=await api.companion(command,command.startsWith('event:')?{...input,reminderOwner:input?.reminderOwner??view?.reminderOwner}:input);if(result.error)throw Error(result.error);return result;}
  const action=operation=>async()=>{try{await operation();await refresh();}catch(error){notice(error.message);}};
  function memoryAdvanced(d, memory){
    const advanced=d.memoryAdvanced;
    if(!advanced)return;
    const memoryOwner=d.memoryOwner;
    return {
      scope:advanced.shared.find(row=>row.id===memory.id)?.scope,
      links:advanced.links.filter(link=>link.key.endsWith(':'+memory.id)),
      share:scope=>action(async()=>{if(scope.kind!=='private'&&!await api.confirm(tr((($) => $['companion-share-this-memory-with-the-selected-characters-a-copy-will-also-be-synchronized-if-the-external-backend-is-enabled']))))return;await run('memory:share',{id:memory.id,scope,memoryOwner});})(),
      add:link=>action(()=>run('memory:link',{memoryId:memory.id,...link,memoryOwner}))(),
      remove:id=>action(()=>run('memory:link',{removeId:id,memoryOwner}))(),
    };
  }
  for(const role of ['presentation','memory']){
    const form=document.getElementById(role+'-model-options');
    const promptEditor=window.attachPromptEditor(role);form.promptEditor=promptEditor;
    if(role==='presentation'){
      form.elements.appearanceEnabled.onchange=async event=>{await api.settings({sceneAutoBody:event.target.checked});};
      api.get().then(s=>{form.elements.appearanceEnabled.checked=s.settings.sceneAutoBody!==false;});
    }
    let serial=0,busy=false;form.routeDirty=false;
    const probeStatus=form.querySelector('.route-probe-status'),results=form.querySelector('.route-results'),picker=form.querySelector('.route-model-picker');
    const tell=text=>{probeStatus.textContent=text;};
    const clearResults=()=>{results.hidden=true;window.renderWindowOptions(picker.id,[]);};
    const invalidate=()=>{serial++;clearResults();};
    const input=()=>({role,...(role==='memory'?{memoryOwner:form.dataset.memoryOwner||''}:{}),prompt:promptEditor.input.value,provider:form.elements.provider.value,baseUrl:form.elements.baseUrl.value,model:form.elements.model.value,apiKey:form.elements.apiKey.value,enabled:form.elements.enabled.checked,...(role==='presentation'?{maxOutputTokens:Number(form.elements.maxOutputTokens.value),timeoutMs:Math.round(Number(form.elements.timeoutSeconds.value)*1000)}:{})});
    const listing=form.querySelector('.route-models'),testing=form.querySelector('.route-test');
    listing.onclick=()=>probe('models');testing.onclick=()=>probe('test');
    async function probe(kind){
      if(busy)return;
      if(kind==='test'&&!form.elements.model.value.trim()){tell(tr((($) => $['companion-choose-or-enter-a-model-name-first'])));return;}
      if(kind==='test'&&!form.reportValidity())return;
      if(kind==='test'&&!await api.confirm(role==='presentation'?tr((($) => $['companion-send-a-simulated-message-to-test-mood-planning-jev-uses-seven-choice-questions-the-chat-protocol-allows-up-to-output-tokens-and-waits-up-to-seconds-no-real-dialogue-or-expression-will-be-applied-charges-may-apply-continue']),{tokens:input().maxOutputTokens,seconds:form.elements.timeoutSeconds.value}):tr((($) => $['companion-send-a-simulated-preference-for-memory-extraction-with-a-2-400-output-token-limit-no-real-memory-will-be-written-charges-may-apply-continue']))))return;
      if(busy)return;
      const version=++serial;busy=true;listing.disabled=testing.disabled=true;form.setAttribute('aria-busy','true');
      if(kind==='models')clearResults();tell(tr(kind==='models'?(($) => $['companion-retrieving-the-model-list-without-sending-a-generation-request']):(($) => $['companion-testing-the-service-and-structured-response'])));
      try{
        const r=await run(kind==='models'?'route:models':'route:test',input());if(version!==serial)return;
        if(kind==='models'){
          window.renderWindowOptions(picker.id,[{value:'',label:tr((($) => $['companion-choose-a-model']))},...r.models.map(id=>({value:id,label:id}))]);results.hidden=false;
          form.elements.baseUrl.value=r.baseUrl;form.routeDirty=true;if(r.models.includes(form.elements.model.value.trim()))picker.value=form.elements.model.value.trim();
          tell(tr((($) => $['companion-found-models-inclusion-in-the-list-does-not-confirm-availability-test-the-selected-model-and-save-this-section']),{count:r.models.length}));
        }else tell(tr((($) => $['companion-test-succeeded-in-ms-settings-were-not-saved-and-no-chat-or-memory-was-written']),{latency:r.latencyMs}));
      }catch(e){if(version===serial)tell(e.message+(kind==='models'&&form.elements.provider.value==='jev'?' '+tr((($) => $['companion-if-jev-does-not-provide-a-model-list-enter-jev-latest-manually-and-test-it-the-list-is-not-fabricated'])):''));}
      finally{busy=false;listing.disabled=testing.disabled=role==='memory'&&view?.memoryEnabled===false;form.setAttribute('aria-busy','false');}
    }
    const edited=()=>{form.routeDirty=true;invalidate();if(busy)void run('route:cancel',{role,...(role==='memory'?{memoryOwner:form.dataset.memoryOwner||''}:{})}).catch(e=>tell(e.message));tell(tr((($) => $['companion-settings-changed-retrieve-or-test-again-then-save-this-section'])));};
    for(const event of ['input','change'])form.addEventListener(event,e=>{if(!results.contains(e.target))edited();});
    picker.onchange=()=>{if(!picker.value)return;form.elements.model.value=picker.value;form.routeDirty=true;tell(tr((($) => $['companion-filled-in-test-the-service-then-save-this-section']),{model:picker.value}));};
    form.onsubmit=async e=>{e.preventDefault();invalidate();try{await run('route:save',input());form.elements.apiKey.value='';form.routeDirty=false;await refresh();tell(tr((($) => $['companion-section-saved'])));}catch(e){tell(e.message);}};
    form.querySelector('.route-cancel').onclick=async()=>{try{invalidate();await run('route:cancel',{role,...(role==='memory'?{memoryOwner:form.dataset.memoryOwner||''}:{})});tell(tr((($) => $['companion-request-canceled-previous-results-will-not-be-applied'])));}catch(error){tell(error.message);}};
    form.querySelector('.route-clear').onclick=async()=>{try{invalidate();await run('route:save',{...input(),apiKey:'',clearKey:true});form.elements.apiKey.value='';form.routeDirty=false;await refresh();tell(tr((($) => $['companion-key-cleared'])));}catch(error){tell(error.message);}};
  }
  function paintMemories(d){
    const memoryOwner=d.memoryOwner,advanced=d.memoryAdvanced,notes=[],actions=[];
    if(advanced){
      notes.push(tr((($) => $['companion-external-items-await-synchronization-or-deletion']),{count:advanced.pending,status:Object.values(advanced.status).join('；')}));
      const index=advanced.index;
      if(index){
        notes.push(tr((($) => $['companion-vector-index-memories-await-encoding']),{cached:index.cached,total:index.total,pending:index.pending})+' '+(index.enabled?tr((($) => $['companion-service-the-first-retrieval-encodes-readable-memories-and-may-incur-charges']),{service:index.service}):tr((($) => $['companion-the-vector-model-is-disabled']))));
        actions.push({label:tr((($) => $['companion-rebuild-or-resume-vector-index'])),disabled:!index.enabled,action:action(async()=>{if(await api.confirm(tr((($) => $['companion-send-memories-for-encoding-to-using-encoding-charges-may-apply-completed-cache-entries-will-be-kept-continue']),{count:index.pending,service:index.service,model:index.model})))await run('memory:rebuild',{confirmed:true,memoryOwner});})});
        actions.push({label:tr((($) => $['companion-cancel-index-rebuild'])),action:action(()=>run('memory:index-cancel',{memoryOwner}))});
      }
      actions.push({label:tr((($) => $['companion-retry-external-synchronization'])),action:action(()=>run('memory:sync',{memoryOwner}))});
      notes.push(...advanced.received.map(row=>'['+tr((($) => $['companion-shared-by']),{owner:row.ownerRoleId})+'] '+row.text));
    }
    const query=search.value.trim().normalize('NFKC').toLowerCase().split(/\s+/);
    const selected=d.memoryItems.filter(memory=>{
      const content=[memory.text,memory.source,...memory.topics,...memory.sources].join(' ').normalize('NFKC').toLowerCase();
      return query.every(term=>content.includes(term)) && (filter.value==='all' || filter.value===memory.group ||
        filter.value==='pinned' && memory.pinned || filter.value==='constraint' && memory.constraint || filter.value==='conflict' && memory.conflict);
    });
    const groups={
      about:$=>$['companion-journal-about'],recent:$=>$['companion-journal-recent'],together:$=>$['companion-journal-together'],
      relationship:$=>$['companion-journal-relationship'],review:$=>$['companion-journal-review'],history:$=>$['companion-journal-history'],
    };
    const pages=Math.max(1,Math.ceil(selected.length/50));memoryPage=Math.min(memoryPage,pages-1);
    const records=[...selected].reverse().slice(memoryPage*50,(memoryPage+1)*50).map(memory=>({
      id:memory.id,text:memory.text,pinned:memory.pinned,review:memory.review,advanced:memory.review?undefined:memoryAdvanced(d,memory),
      meta:[tr(groups[memory.group]),memory.categoryName?recall(memory.categoryName):'',memory.conflict?tr($=>$['companion-may-conflict-with-another-memory-please-review']):'',
        memory.source || tr(memory.sources.includes('manual')?($=>$['companion-journal-manual']):($=>$['companion-journal-chat'])),
        new Date(memory.created).toLocaleString(window.desketI18n?.language||'zh-CN')].filter(Boolean).join(' · '),
      save:text=>action(()=>run('memory:save',{id:memory.id,text,memoryOwner}))(),
      pin:action(()=>run('memory:save',{id:memory.id,pinned:!memory.pinned,memoryOwner})),
      forget:action(async()=>{if(await api.confirm(tr((($) => $['companion-delete-this-memory-and-record-a-forget-marker-to-prevent-automatic-reimport']))))await run('memory:delete',{id:memory.id,memoryOwner});}),
    }));
    const page=offset=>()=>{memoryPage+=offset;paintMemories(d);};
    window.renderCompanionRecords.memories({owner:memoryOwner,enabled:d.memoryEnabled!==false,records,notes,actions,
      pageLabel:pages>1?tr((($) => $['companion-memories-page-50-per-page']),{count:selected.length,page:memoryPage+1,pages}):undefined,
      previous:memoryPage>0?page(-1):undefined,next:memoryPage+1<pages?page(1):undefined,
    });
  }
  function paintEvents(d){
    const statuses={done:(($) => $['companion-delivered']),queued:(($) => $['companion-waiting-to-send']),sending:(($) => $['companion-processing']),deferred:(($) => $['companion-waiting-for-an-available-window']),uncertain:(($) => $['companion-status-unknown-no-automatic-retry']),failed:(($) => $['companion-delivery-failed-check-the-qq-send-log']),expired:(($) => $['companion-expired'])};
    const detail=job=>{
      if(job.delivery==='uncertain')return tr((($) => $['companion-delivery-status-is-unknown-please-check-it-no-automatic-retry-is-scheduled']));
      if(job.channels)return Object.entries(job.channels).map(([key,channel])=>(key==='qq'?'QQ':tr((($) => $['companion-desktop'])))+': '+(statuses[channel.status]?tr(statuses[channel.status]):channel.status)).join(' / ');
      if(job.delivery==='deferred')return tr((($) => $['companion-waiting-for-an-available-window-or-channel-before-trying-again']));
      if(job.delivered)return tr((($) => $['companion-reminder-delivered']));
      return tr(job.generation==='done'?(($) => $['companion-greeting-cached']):job.generation==='failed'?(($) => $['companion-generation-failed-a-local-reminder-will-be-used']):(($) => $['companion-generating']));
    };
    const records=d.eventItems.map(event=>({
      id:event.id,label:tr((($) => $['companion-beijing-time']),{title:event.title,when:event.when.replace('T',' '),annual:event.annual?' / '+tr((($) => $['companion-every-year'])):'',status:tr(!event.confirmed?(($) => $['companion-awaiting-confirmation']):event.enabled?(($) => $['companion-enabled']):(($) => $['companion-disabled']))}),
      detail:Object.entries(d.occurrences).filter(([key])=>key.startsWith(event.id+':')).map(([,job])=>detail(job)).join('；'),
      edit:{label:tr(event.confirmed?(($) => $['companion-edit']):(($) => $['companion-review-and-confirm'])),action(){
        const form=$('#event-add');form.dataset.reminderOwner=d.reminderOwner||'';
        for(const key of ['id','title','when','advanceHours','remindMinutes','channel'])form.elements[key].value=event[key];
        for(const key of ['annual','generate','enabled'])form.elements[key].checked=key==='enabled'&&!event.confirmed?true:event[key];
        form.scrollIntoView({block:'center'});
      }},
      remove:action(async()=>{if(await api.confirm(tr((($) => $['companion-delete-this-event-and-its-cached-data']))))await run('event:delete',{id:event.id,reminderOwner:d.reminderOwner});}),
    }));
    window.renderCompanionRecords.events({enabled:d.remindersEnabled!==false,records});
  }
  const usage=row=>tr((($) => $['companion-calls-succeeded-failed-or-canceled']),{attempts:row.attempts,success:row.success,failed:row.failed,error:row.lastError?' / '+row.lastError:''});
  function paint(d){if(previewIdentity&&previewIdentity!==identity(d))clearPreview(tr((($) => $['companion-the-memory-or-character-changed-please-preview-again'])));view=d;const memoryForm=$('#memory-add');if(!memoryForm.elements.text.value)memoryForm.dataset.memoryOwner=d.memoryOwner||'';const eventForm=$('#event-add');if(!eventForm.elements.title.value&&!eventForm.elements.id.value)eventForm.dataset.reminderOwner=d.reminderOwner||'';revision=d.revision;const u=d.usage.dialogue;$('#companion-usage').textContent=tr((($) => $['companion-character-dialogue-current-tasks']),{usage:u?usage(u):tr((($) => $['companion-no-calls-yet'])),jobs:d.busy.join('、')||tr((($) => $['companion-none']))});$('#memory-auto').checked=d.automaticMemory;
    for(const form of [...routes.querySelectorAll('form'),...$('#memory-routes').querySelectorAll('form')]){const role=form.dataset.role,r=d.routes[role],u=d.usage[role];if(role==='memory'&&!form.routeDirty)form.dataset.memoryOwner=d.memoryOwner||'';if(!form.routeDirty&&form.getAttribute('aria-busy')!=='true'&&!form.contains(document.activeElement)){for(const key of ['provider','baseUrl','model'])form.elements[key].value=r[key];form.elements.enabled.checked=r.enabled;form.promptEditor.set(r.prompt);if(role==='presentation'){form.elements.maxOutputTokens.value=r.maxOutputTokens??10000;form.elements.timeoutSeconds.value=(r.timeoutMs??12000)/1000;}}form.querySelector('.route-state').textContent=[tr(r.hasKey?(r.keyPersisted?(($) => $['companion-key-saved-in-encrypted-storage']):(($) => $['companion-key-is-available-only-for-this-process'])):(($) => $['companion-no-key-optional-for-a-local-service'])),u?usage(u):'',u?.lastError&&role==='presentation'?tr((($) => $['companion-local-presentation-is-used-if-planning-fails-and-may-be-conservative'])):''].filter(Boolean).join(' ');}
    const pendingCount=d.pendingCount||0;
    const pendingRefCount=d.pendingRefCount||0;
    const uncollectedCount=d.uncollectedCount||0;
    const issueCount=d.issueCount||0;
    const issueRefCount=d.issueRefCount||0;
    const normalPendingCount=d.normalPendingCount!==undefined?d.normalPendingCount:Math.max(0,pendingCount-(issueCount-issueRefCount));
    const totalActionable=pendingCount+pendingRefCount+issueRefCount;
    const issueReasons=Array.isArray(d.issueReasons)?d.issueReasons:[];
    const issueBatchCount=d.issueBatch?.count||0;
    const memoryBusy=Array.isArray(d.busy)&&d.busy.includes('memory');
    const sourceIssue=issueReasons.some(code=>['invalid-source','unattributable','invalid-shape','truncated','refused','invalid-json','invalid-memory','unfinished-wrapper','reasoning-only','missing','empty'].includes(code));
    const issueLabel=issueCount>0?tr(sourceIssue?(($)=>$['companion-issue-unverified-source-count']):(($)=>$['companion-issue-invalid-result-count']),{count:issueCount}):'';
    const pendingLabel=normalPendingCount>0?tr((($)=>$['companion-pending-memory-count']),{count:normalPendingCount}):'';
    const waitingRefsLabel=pendingRefCount>0?tr((($)=>$['companion-pending-ref-count']),{count:pendingRefCount}):'';
    const uncollectedLabel=uncollectedCount>0?tr((($)=>$['companion-uncollected-count']),{count:uncollectedCount}):'';
    const baseSummary=d.memoryEnabled===false?tr((($) => $['companion-the-memory-plugin-is-disabled-saved-memories-and-pending-messages-are-retained-extraction-and-retrieval-are-paused-enable-the-plugin-to-resume'])):d.memoryPaused?tr((($) => $['companion-automatic-summarization-is-paused-check-the-summary-model-settings-then-select-retry-paused-summarization']),{error:d.usage.memory?.lastError?tr((($) => $['companion-latest-error']),{error:d.usage.memory.lastError}):''}):tr(!d.routes.memory.enabled?(($) => $['companion-the-memory-summary-model-is-disabled-configure-and-save-the-model-above-then-enable-automatic-summarization-below']):d.automaticMemory?(($) => $['companion-automatic-summarization-is-on-and-runs-after-every-six-successful-dialogue-turns']):(($) => $['companion-the-memory-summary-model-is-enabled-automatic-summarization-is-off']));
    $('#memory-use').checked=d.useMemories!==false;
    $('#memory-notices').checked=d.memoryNotices!==false;
    $('#memory-online').checked=d.memoryOnline;
    const contextToggle=$('#memory-context'),contextHelp=$('#memory-context-help');
    const route=d.routes.memory;
    const ready=d.onlineChat!==false && route.enabled && route.model && route.baseUrl;
    const canProcess=d.memoryEnabled!==false && !!d.memoryOnline && !!ready;
    if(contextToggle)contextToggle.checked=!!d.memoryContextAllowed;
    if(contextHelp)contextHelp.textContent=ready?tr($=>$['companion-journal-context-help'],{service:route.baseUrl,model:route.model}):tr($=>$['companion-journal-context-offline']);
    $('#memory-target').textContent=ready?tr($=>$['companion-journal-permission'],{service:route.baseUrl,model:route.model}):tr($=>$['companion-journal-offline']);
    const joinSep=/^en/i.test(window.desketI18n?.language||'')?' ':'。';
    $('#memory-summary-status').textContent=!d.memoryOnline && d.memoryEnabled!==false?[issueLabel,pendingLabel,waitingRefsLabel,uncollectedLabel].filter(Boolean).join(joinSep):[baseSummary,issueLabel,pendingLabel,waitingRefsLabel,uncollectedLabel].filter(Boolean).join(joinSep);
    const retryButton=$('#memory-retry');
    retryButton.hidden=totalActionable===0;
    retryButton.textContent=tr(issueCount>0?(($)=>$['companion-retry-issue-messages']):d.memoryPaused?(($)=>$['companion-retry-paused-processing']):pendingCount===0&&pendingRefCount>0?(($)=>$['companion-restore-queued-batch']):(($)=>$['companion-process-one-batch']));
    const discardButton=$('#memory-discard-issues');
    if(discardButton){discardButton.hidden=issueBatchCount===0;discardButton.textContent=tr((($)=>$['companion-discard-issue-messages']));}
    paintMemories(d);
    paintEvents(d);
    eventStatus.textContent=d.remindersEnabled===false?tr((($) => $['companion-the-reminder-plugin-is-disabled-events-and-records-are-retained-enable-the-plugin-to-resume'])):'';
    for(const control of $('#event-add').querySelectorAll('input,select,button:not([data-slot=select-trigger])'))control.disabled=d.remindersEnabled===false;
    for(const control of memoryHost.querySelectorAll('textarea,input,select,button:not([data-slot=select-trigger])')){if(control===search||control===filter||control.closest('#memory-items'))continue;if(control.id==='memory-retry'){control.disabled=!canProcess||memoryBusy||retrySubmitting||discardSubmitting||totalActionable===0;continue;}if(control.id==='memory-discard-issues'){control.disabled=d.memoryEnabled===false||memoryBusy||retrySubmitting||discardSubmitting||issueBatchCount===0;continue;}if(control.id==='memory-context'){control.disabled=!canProcess;continue;}control.disabled=d.memoryEnabled===false||control.id==='memory-online'&&!ready; }
    if(d.error)notice(d.error);
  }
  async function refresh(){if(loading)return;loading=true;try{paint(await run('view'));}finally{loading=false;}}
  for(const [id,field] of Object.entries({'memory-auto':'enabled','memory-use':'useMemories','memory-online':'allowOnline','memory-context':'allowContext','memory-notices':'notices'})){
    const control=$('#'+id);
    if(!control)continue;
    control.onchange=async()=>{
      control.disabled=true;
      try{await run('memory:settings',{[field]:control.checked});}
      catch(error){notice(error.message);}
      finally{await refresh();}
    };
  }
  $('#memory-add').onsubmit=async e=>{e.preventDefault();try{await run('memory:save',{text:e.target.elements.text.value,memoryOwner:e.target.dataset.memoryOwner||''});e.target.reset();await refresh();notice(tr((($) => $['companion-saved-locally-no-model-request-was-made'])));}catch(e){notice(e.message);}};
  $('#memory-add').onreset=()=>queueMicrotask(()=>{$('#memory-add').dataset.memoryOwner=view?.memoryOwner||'';});
  $('#memory-retry').onclick=async()=>{
    const hasActionable=view&&(view.pendingCount>0||view.pendingRefCount>0||view.issueCount>0);
    if(retrySubmitting||discardSubmitting||!view||view.memoryEnabled===false||!view.memoryOnline||!hasActionable||(Array.isArray(view.busy)&&view.busy.includes('memory')))return;
    const frozen={memoryOwner:view.memoryOwner,memoryContext:view.memoryContext,revision:view.revision,paused:!!view.memoryPaused,pendingCount:view.pendingCount||0,pendingRefCount:view.pendingRefCount||0,issueBatchCount:view.issueBatch?.count||0,contextAllowed:!!view.memoryContextAllowed};
    const retryButton=$('#memory-retry');
    retrySubmitting=true;retryButton.disabled=true;
    try{
      const baseMessage=frozen.issueBatchCount>0
        ? tr((($)=>$['companion-retry-issue-messages-confirm']),{count:frozen.issueBatchCount})
        : frozen.paused
          ? tr((($)=>$['companion-retry-up-to-six-user-messages-with-a-2-400-output-token-memory-model-limit-charges-may-apply-continue']))
          : frozen.pendingCount===0&&frozen.pendingRefCount>0
            ? tr((($)=>$['companion-restore-queued-batch-confirm']),{count:frozen.pendingRefCount})
            : tr((($)=>$['companion-process-up-to-six-user-messages-with-a-2-400-output-token-memory-model-limit-charges-may-apply-continue']),{count:frozen.pendingCount});
      const message=frozen.contextAllowed?`${baseMessage} ${tr((($)=>$['companion-journal-context-confirm-note']))}`:baseMessage;
      if(!await api.confirm(message))return;
      await run('memory:retry',{memoryOwner:frozen.memoryOwner,memoryContext:frozen.memoryContext,revision:frozen.revision});
    }catch(e){notice(e.message);}
    finally{retrySubmitting=false;await refresh().catch(err=>notice(err.message));}
  };
  const discardButton=$('#memory-discard-issues');
  if(discardButton)discardButton.onclick=async()=>{
    if(discardSubmitting||retrySubmitting||!view||view.memoryEnabled===false||!(view.issueBatch?.count>0)||(Array.isArray(view.busy)&&view.busy.includes('memory')))return;
    const frozen={memoryOwner:view.memoryOwner,memoryContext:view.memoryContext,revision:view.revision,count:view.issueBatch.count,snapshotHash:view.issueBatch.snapshotHash};
    discardSubmitting=true;discardButton.disabled=true;
    try{
      if(!await api.confirm(tr((($)=>$['companion-discard-issue-messages-confirm']),{count:frozen.count})))return;
      await run('memory:discard-issues',{memoryOwner:frozen.memoryOwner,memoryContext:frozen.memoryContext,revision:frozen.revision,snapshotHash:frozen.snapshotHash});
    }catch(e){notice(e.message);}
    finally{discardSubmitting=false;await refresh().catch(err=>notice(err.message));}
  };
  $('#memory-cancel').onclick=async()=>{try{await run('route:cancel',{role:'memory'});}catch(e){notice(e.message);}};
  $('#event-add').onsubmit=async e=>{e.preventDefault();const f=e.target,input={channel:'desktop',reminderOwner:f.dataset.reminderOwner||''};for(const key of ['id','title','when','advanceHours','remindMinutes','channel'])input[key]=f.elements[key].value;for(const key of ['annual','generate','enabled'])input[key]=f.elements[key].checked;try{await run('event:save',input);f.reset();f.elements.id.value='';await refresh();notice(tr((($) => $['companion-event-confirmed-and-saved'])));}catch(e){notice(e.message);}};
  $('#event-add').onreset=()=>queueMicrotask(()=>{const f=$('#event-add');f.elements.id.value='';f.dataset.reminderOwner=view?.reminderOwner||'';});
  for(const section of sections)section.ontoggle=()=>{if(section.open)refresh().catch(e=>notice(e.message));};api.onUpdate(s=>{if(previewIdentity&&(s.companion?.memoryOwner!==view?.memoryOwner||s.companion?.memoryContext!==view?.memoryContext||s.companion?.revision!==revision))clearPreview(tr((($) => $['companion-the-memory-or-character-changed-please-preview-again'])));const check=routes.querySelector('[name=appearanceEnabled]');if(check)check.checked=s.settings.sceneAutoBody!==false;if(sections.some(el=>el.open)&&(s.companion?.memoryOwner!==view?.memoryOwner||s.companion?.reminderOwner!==view?.reminderOwner||s.companion?.revision!==revision&&!sections.some(el=>el.contains(document.activeElement))))refresh().catch(e=>notice(e.message));});
  window.desketI18n?.on('languageChanged',()=>{if(view)paint(view);if(renderedPreview)paintPreview(renderedPreview);});
  window.__companionReady=true;
})();
