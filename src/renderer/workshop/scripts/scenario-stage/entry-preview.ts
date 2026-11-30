// @ts-nocheck — Legacy browser script or shared CommonJS module.
import i18next from 'i18next';
import zhCN from '../../../shared/locales/scenario-entry/zh-CN';
import zhHK from '../../../shared/locales/scenario-entry/zh-HK';
import zhTW from '../../../shared/locales/scenario-entry/zh-TW';
import en from '../../../shared/locales/scenario-entry/en';

const previewI18n=i18next.createInstance();
const resources={'zh-CN':{translation:zhCN},'zh-HK':{translation:zhHK},'zh-TW':{translation:zhTW},en:{translation:en}};
previewI18n.init({resources,lng:'zh-CN',fallbackLng:'zh-CN',keySeparator:false,initAsync:false,interpolation:{escapeValue:false}});

{
  const stylesheet = new URL('./entry-preview.css',document.currentScript.src).href;
  window.createSceneEntryPreview = (form,lastChoice) => {
    document.head.append(Object.assign(document.createElement('link'),{rel:'stylesheet',href:stylesheet}));
    const panel = document.createElement('section');
    panel.id = 'scene-preview';
    panel.setAttribute('aria-labelledby','preview-title');
    panel.innerHTML = `<h2 id="preview-title"></h2>
      <p id="preview-place" class="muted"></p>
      <div id="preview-frame"><div id="preview-art" aria-hidden="true"></div><p id="preview-status" role="status"></p></div>
      <div id="preview-cast" class="muted"></div>`;
    const controls = [...form.children], split = controls.indexOf(lastChoice) + 1;
    const choices = Object.assign(document.createElement('div'),{className:'catalog-choices'});
    const commit = Object.assign(document.createElement('div'),{className:'catalog-commit'});
    choices.append(...controls.slice(0,split));
    commit.append(...controls.slice(split));
    form.append(choices,panel,commit);
    form.classList.add('with-entry-preview');
    return createPreviewRenderer(panel);
  };
}

function createPreviewRenderer(panel) {
  const art = panel.querySelector('#preview-art');
  const title = panel.querySelector('#preview-title');
  const status = panel.querySelector('#preview-status');
  const place = panel.querySelector('#preview-place');
  const cast = panel.querySelector('#preview-cast');
  let key, revision = 0, timer, language = window.desketI18n?.language || 'zh-CN', languageChanges=0, hasSelection=false, selectedNames=[], readyMembers=[];
  panel.dataset.state = 'loading';
  function updateCopy(){
    const t=previewI18n.getFixedT(language);title.textContent=t(($)=>$['scenario-entry-title']);
    status.textContent=panel.dataset.state==='loading'?t(($)=>$['scenario-entry-loading']):panel.dataset.state==='empty'?t(($)=>$['scenario-entry-empty']):panel.dataset.state==='error'?t(($)=>$['scenario-entry-error']):'';
    if(panel.dataset.state!=='ready'||!readyMembers.length)cast.textContent=hasSelection?t(($)=>$['scenario-entry-cast'])+(selectedNames.join(t(($)=>$['scenario-entry-separator']))||t(($)=>$['scenario-entry-none'])):'';
    else for(const {actor,name} of readyMembers)name.textContent=actor.localizedNames?.[language]||actor.name;
  }
  function setLanguage(value){if(Object.hasOwn(resources,value)){language=value;updateCopy();}}
  updateCopy();
  if(window.interfaceLanguage?.onChange){
    window.interfaceLanguage.onChange(value=>{languageChanges++;setLanguage(value);});
    const before=languageChanges;
    Promise.resolve(window.interfaceLanguage.get()).then(value=>{if(before===languageChanges)setLanguage(value);}).catch(()=>{});
  }else window.desketI18n?.on('languageChanged',setLanguage);

  function image(source,className = '') {
    const picture = Object.assign(new Image(),{alt:'',draggable:false,className});
    picture.src = source;
    return picture;
  }

  function compose({background,tables,actors}) {
    const layers = [image(background,'preview-background')];
    const members = [], entries = [], occupied = new Set();
    if (tables) layers.push(image(tables,'preview-tables'));
    for (const actor of actors) {
      const node = document.createElement('div');
      node.className = actor.near ? 'preview-actor near' : 'preview-actor';
      node.dataset.actor = actor.id;
      node.style.left = `${actor.center*100}%`;
      node.style.bottom = `${(1-actor.floor)*100}%`;
      node.style.height = `${actor.height*100}%`;
      node.style.aspectRatio = String(actor.ratio);
      node.hidden = occupied.has(actor.slot);
      if (actor.slot !== null) occupied.add(actor.slot);
      node.append(...actor.layers.map(source => image(source)));
      layers.push(node);
      const member = Object.assign(document.createElement('div'),{className:'preview-member'});
      const mini = Object.assign(document.createElement('span'),{className:'preview-mini'});
      mini.append(...actor.layers.map(source => image(source)));
      const name = Object.assign(document.createElement('span'),{textContent:actor.name});
      entries.push({actor,name});
      member.append(mini,name);
      members.push(member);
    }
    return {layers,members,entries};
  }

  return (selection,label,names) => {
    const next = JSON.stringify(selection);
    if (next === key) return;
    key = next;
    hasSelection=!!selection;selectedNames=names;
    const current = ++revision;
    clearTimeout(timer);
    readyMembers=[];
    art.replaceChildren();
    place.textContent = label;
    panel.dataset.state = selection ? 'loading' : 'empty';
    updateCopy();
    if (!selection) return;
    timer = setTimeout(async () => {
      try {
        const result = await window.scene.command('entry-preview',selection);
        if (current !== revision) return;
        const {layers,members,entries} = compose(result);
        await Promise.all([...layers,...members].flatMap(node => node instanceof HTMLImageElement ? [node] : [...node.querySelectorAll('img')]).map(node => node.decode()));
        if (current !== revision) return;
        art.replaceChildren(...layers);
        if (members.length) cast.replaceChildren(...members);
        readyMembers=entries;panel.dataset.state = 'ready';updateCopy();
      } catch {
        if (current !== revision) return;
        panel.dataset.state = 'error';
        updateCopy();
      }
    },70);
  };
}
