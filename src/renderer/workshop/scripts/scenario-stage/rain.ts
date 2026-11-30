// @ts-nocheck — Legacy browser script or shared CommonJS module.
'use strict';

window.createStageRain = ({actors,command,appearance,drawExpression,text=value=>value,displayName=actor=>actor.role.name}) => {
  const panel = document.querySelector('.environment-panel');
  if (!panel) return;
  const make = (tag,props) => Object.assign(document.createElement(tag),props);
  const rain = make('div',{id:'stage-rain',hidden:true});
  rain.setAttribute('aria-hidden','true');
  for (let index = 0; index < 72; index++) {
    const drop = make('i');
    const duration = 550 + (index*37)%450;
    drop.style.left = `${(index*29.77)%115}%`;
    drop.style.setProperty('--still-top',`${(index*37)%95}%`);
    drop.style.height = `${18+(index*17)%31}px`;
    drop.style.animationDuration = `${duration}ms`;
    drop.style.animationDelay = `${-((index*193)%duration)}ms`;
    drop.style.opacity = `${.32+((index*13)%44)/100}`;
    rain.append(drop);
  }
  document.getElementById('camera').append(rain);
  const surface = make('div',{className:'rain-surface field',hidden:true});
  const conditions = make('strong'), feedback = make('output',{role:'status'});
  const roster = make('div',{className:'rain-roster'});
  surface.append(conditions,roster,feedback);
  panel.append(surface);
  const areas = {outdoor:(($) => $['scene-outdoors']),indoor:(($) => $['scene-indoors']),partial:(($) => $['scene-partly-sheltered']),unreviewed:(($) => $['scene-rain-area-needs-review']),unavailable:(($) => $['scene-no-rain-assets'])};
  const rows = new Map(), painted = new Map(), timers = new Map();
  let current, waiting, busy = false;

  function clearReaction(actor) {
    if (!timers.has(actor)) return;
    clearTimeout(timers.get(actor));
    timers.delete(actor);
    delete actor.weatherEmotion;
    delete actor.node.dataset.weatherReaction;
    drawExpression(actor);
  }

  function react(actor, operation) {
    clearReaction(actor);
    const emotion = operation === 'soak' ? 'displeased' : 'relieved';
    if (!waiting || !actor.front || actor.manualEmotion != null || !actor.pose.expressions?.[emotion]
        || actor.eyes.classList.contains('substate-suppressed')) return;
    actor.weatherEmotion = actor.node.dataset.weatherReaction = emotion;
    drawExpression(actor);
    timers.set(actor,setTimeout(() => clearReaction(actor),1500));
  }

  function paintLegacy(actor) {
    let effect = actor.node.querySelector('.rain-wet');
    if (!effect) {
      effect = make('span',{className:'rain-wet',hidden:true});
      effect.setAttribute('aria-hidden','true');
      for (const [left,top] of [[40,25],[51,27],[33,37],[45,42],[57,39],[68,43],[31,49],[65,52],[42,53],[56,50],[46,59],[61,59],[72,57],[32,56]]) {
        const drop = make('i');
        drop.style.left = `${left}%`;
        drop.style.top = `${top}%`;
        effect.append(drop);
      }
      actor.body.parentElement.append(effect);
    }
    effect.style.maskImage = `url(${JSON.stringify(actor.body.src)})`;
    effect.hidden = false;
    actor.body.classList.add('rain-wet-body');
    actor.node.dataset.rainArt = 'legacy';
  }

  async function paint(actor,item) {
    const {pose} = actor, substate = actor.node.dataset.substate;
    const preset = substate === 'original' && (actor.front || pose.back) && pose.substates?.find(state => state.id === item.original);
    const key = JSON.stringify([actor.node.dataset.outfit,actor.stance,substate,actor.front,item.wet,item.heldWet,item.manualWet,preset?.id,item.legacy]);
    if (painted.get(actor) === key) return;
    painted.set(actor,key);
    actor.node.dataset.rainSurface = item.wet ? 'wet' : 'dry';
    delete actor.rainPreset;
    const effect = actor.node.querySelector('.rain-wet');
    if (effect) effect.hidden = true;
    actor.body.classList.remove('rain-wet-body');
    actor.refreshLook?.();
    actor.node.dataset.rainArt = item.manualWet ? 'manual' : item.wet ? 'status' : 'none';
    if (!item.heldWet || item.manualWet) return;
    if (preset) try {
      const sources = [preset.effect,...(preset.layers || []).flatMap(layer => layer.frames.map(frame => frame.src))].filter(Boolean);
      await Promise.all(sources.map(source => { const image = new Image(); image.src = source; return image.decode(); }));
      if (painted.get(actor) !== key || actor.pose !== pose || actor.node.dataset.substate !== substate) return;
      actor.rainPreset = {pose,item:preset};
      actor.refreshLook?.();
      actor.node.dataset.rainArt = 'original';
      return;
    } catch { if (painted.get(actor) !== key) return; }
    if (item.legacy && substate === 'original') paintLegacy(actor);
  }

  for (const [id,actor] of actors) {
    const row = make('div',{className:'rain-row'}), label = make('span'), detail = make('small');
    const button = make('button',{type:'button'});
    button.dataset.actor = id;
    if (id === 'example-work.bunji') button.id = 'rain-action';
    row.append(label,button,detail);
    roster.append(row);
    rows.set(id,{label,button,detail});
    const look = () => ({actor:id,outfit:actor.node.dataset.outfit,pose:actor.stance,substate:actor.node.dataset.substate});
    let previous = JSON.stringify(look()), facing = actor.front;
    new MutationObserver(() => {
      const selection = look(), next = JSON.stringify(selection), moved = facing !== actor.front;
      facing = actor.front;
      if (next === previous && !moved) return;
      clearReaction(actor);
      if (moved) {
        const item = current?.actors.find(member => member.id === id);
        if (item) void paint(actor,item);
      }
      if (next !== previous && selection.substate) void command('rain-look',selection).catch(() => {});
      previous = next;
    }).observe(actor.node,{attributes:true,attributeFilter:['data-outfit','data-pose','data-substate','data-facing']});
    button.onclick = async () => {
      const item = current?.actors.find(member => member.id === id);
      if (!item || busy || !waiting) return;
      const action = item.wet ? 'dry' : 'soak';
      busy = true;
      feedback.textContent = '';
      render(current,waiting);
      try {
        await command('rain-surface',{actor:id,action});
        if (action === 'dry' && item.manualWet) {
          await appearance.dry(id);
          await command('rain-look',look());
        }
        react(actor,action);
      } catch (error) { feedback.textContent = error.message.replace(/^Error invoking remote method '[^']+': Error: /,''); }
      finally { busy = false; render(current,waiting); }
    };
  }

  function render(state, enabled) {
    current = state;
    waiting = enabled;
    if (!enabled) for (const actor of actors.values()) clearReaction(actor);
    rain.hidden = !state?.region;
    surface.hidden = !state || state.area === 'unavailable' && !state.actors.some(actor => actor.wet);
    if (!state) return;
    conditions.textContent = `${text(state.weather === 'rain' ? (($) => $['scene-rain']) : (($) => $['scene-no-rain']))} · ${text(areas[state.area] || '')}`;
    if (state.region) {
      const [left,top,right,bottom] = state.region;
      rain.style.clipPath = `inset(${top}% ${100-right}% ${100-bottom}% ${left}%)`;
    }
    for (const item of state.actors) {
      const {label,button,detail} = rows.get(item.id), actor = actors.get(item.id);
      label.textContent = `${displayName(actor) || item.name} · ${text(item.wet ? (($) => $['scene-wet']) : (($) => $['scene-dry']))}`;
      button.textContent = text(item.wet ? (($) => $['scene-dry-with-a-towel']) : (($) => $['scene-spend-some-time-in-the-rain']));
      button.disabled = busy || !waiting || item.exposed === item.wet;
      detail.textContent = item.wet && !(item.original || item.legacy || item.manualWet) ? text((($) => $['scene-no-wet-assets-for-this-pose'])) : '';
      void paint(actor,item);
    }
  }

  return render;
};
