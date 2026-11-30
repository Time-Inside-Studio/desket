'use strict';

const bunji = 'example-work.bunji';
const legacy = new Set(['genba/Background_genba_shizaiokiba','genba/Background_genba_tsumeshonai']);
const outdoor = new Set([
  'genba_chushajou','genba_gatemae','genba_shizaiokiba','genba_tsumeshomae','genba_truckmae_tsumininashi','genba_truckmae_tuminiari',
  'genbaberandasurabu_sepa','genbaberandasurabu_surabuhari','genbaberandasurabu_tesurimotokabe','genbabeyasurabu_insert',
  'genbabeyasurabu_surabuhari','genbakaidanmaesurabu_surabuhari','shatakumae','shatakushuhen_yamamichi','umi_teibou',
]);
const indoor = new Set(['genba_jimusho','genba_trucknai','genba_tsumeshonai','shataku_daidokoro','shataku_datsuijo','shataku_ima']);
const partial = new Map(Object.entries({
  konbini_genba:[0,46,49,100], genba_benjo:[0,92,100,100], genbaberanda_katawakukaitai:[84,22,100,42],
  genbaberanda_surabuhari:[84,22,100,42], umi_doukutsu:[52,34,83,55],
}));

function exposure(view) {
  if (!view.variants.some(variant => variant.weather === 'rain')) return {area:'unavailable'};
  const name = view.id.split('/').at(-1).replace(/^Background_/, '');
  if (outdoor.has(name)) return {area:'outdoor',region:[0,0,100,100]};
  if (indoor.has(name)) return {area:'indoor'};
  if (partial.has(name)) return {area:'partial',region:partial.get(name)};
  return {area:'unreviewed'};
}

function validateLook(actor, look) {
  const {outfit,pose,substate} = look;
  const looks = actor.wardrobe?.looks;
  const poses = looks && Object.hasOwn(looks,outfit) ? looks[outfit].poses : null;
  if (!poses || !Object.hasOwn(poses,pose) || pose !== actor.seat.stance && !Object.hasOwn(actor.seat.posePlacements || {},pose)
    || !poses[pose].substates?.some(item => item.id === substate)) throw Error('无效的舞台外观');
  return {outfit,pose,substate};
}

function rainState(scene, scenery, wet = new Set(), looks = new Map()) {
  if (!scene) return null;
  const {area,region} = exposure(scene.view), raining = scenery.environment.weather === 'rain';
  return {weather:raining?'rain':'clear',area,region:raining ? region || null : null,actors:scene.actors.map(actor => {
    const id = actor.characterId, look = looks.get(id);
    const stance = look?.pose || actor.seat.stance;
    const pose = actor.wardrobe?.looks[look?.outfit || actor.wardrobe.initial]?.poses[stance];
    const position = actor.seat.posePlacements?.[stance] || actor.seat;
    const exposed = raining && (area === 'outdoor' || region && position.center / 19.2 >= region[0] && position.center / 19.2 <= region[2]
      && position.floor / 10.8 >= region[1] && position.floor / 10.8 <= region[3]);
    const manualWet = pose?.substates?.some(item => item.id === look?.substate && item.surface === 'wet') || false;
    const presets = (pose?.substates || []).filter(item => item.surface === 'wet' && (item.layers?.length || item.effect));
    const original = (presets.find(item => item.layers?.length) || presets[0])?.id || null;
    return {id,name:actor.name,exposed:!!exposed,wet:wet.has(id) || manualWet,heldWet:wet.has(id),manualWet,original,
      legacy:legacy.has(scene.view.id) && id === bunji};
  })};
}

function changeWet(state, wet, id, action) {
  const actor = state?.actors.find(item => item.id === id);
  if (action === 'soak' && actor?.exposed && !actor.wet) wet.add(id);
  else if (action === 'dry' && actor && !actor.exposed && actor.wet) wet.delete(id);
  else throw Error('当前无法执行这个湿身操作');
}

function withConditions(backdrop, state) {
  if (!state) return backdrop;
  const {weather,region,area,actors} = state;
  const bodyStates = actors.map(({id,name,wet,exposed}) => ({characterId:id,name,surface:wet?'wet':'dry',exposed}));
  return {...backdrop,conditions:{weather,area,indoors:area === 'indoor',rainReachesStage:!!region,bodyStates,
    ...(bodyStates.length === 1 ? {bodyState:bodyStates[0]} : null)}};
}

module.exports = {exposure,validateLook,rainState,changeWet,withConditions};
