const path = require('node:path');
const os = require('node:os');
const {randomUUID} = require('node:crypto');
const semver = require('semver');
const C = require('./package-contract.cjs');
const P = require('./package-files.cjs');
const Project = require('./package-project.cjs');
const {CharacterPack, validateManifest} = require('../character-pack.cjs');
const {createStaticPack} = require('../character-pack-template.cjs');
const {faceMappings} = require('../composition.js');
const Anchors = require('../anchors.js');

const mime = new Map([['.png','image/png'],['.webp','image/webp'],['.gif','image/gif'],['.jpg','image/jpeg'],['.jpeg','image/jpeg']]);
const eyes = ['neutral', 'blink', 'sleep'];
const families = ['neutral', 'eat'];
const pngLimit = C.LIMITS.character.file;
const signature = Buffer.from([137,80,78,71,13,10,26,10]);
const asJSON = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');

function readPNG(source) {
  const data = Buffer.isBuffer(source) ? source : P.read(source, pngLimit);
  const width = data.length >= 24 ? data.readUInt32BE(16) : 0;
  const height = data.length >= 24 ? data.readUInt32BE(20) : 0;
  if (!data.subarray(0, 8).equals(signature) || data.toString('ascii', 12, 16) !== 'IHDR' ||
      !width || !height || width > 4096 || height > 4096) throw Error('请选择尺寸在 1–4096 像素之间的 PNG 图片。');
  return {data, width, height};
}

function outerManifest(manifest) {
  return {
    packageType:'character', contentKind:'character', contentManifest:'payload/character-pack.json',
    packageId:manifest.characterId, publisherId:'local.content', name:manifest.name,
    version:manifest.packageVersion, license:'All rights reserved', host:'*', dependencies:[],
  };
}

function openPayload(source, published = undefined) {
  const pack = new CharacterPack(source);
  pack.validate();
  if (published) {
    C.need(published.packageType === 'character' && published.contentManifest === 'payload/character-pack.json',
      'pkg-character-contract');
    C.need(published.packageId === pack.manifest.characterId && published.version === pack.manifest.packageVersion,
      'pkg-content-identity');
  }
  return {
    source, manifest:pack.manifest, published:published || outerManifest(pack.manifest),
    appearance:pack.read('appearance'), rules:pack.read('appearanceRules'),
    interaction:pack.read('interactionRules'), profile:pack.read('profile'), persona:pack.read('persona'),
  };
}

function makeCharacterEditor() {
  let current;
  function close() {
    if (!current) return;
    const {workspace} = current;
    current = undefined;
    P.removeOwned(path.dirname(workspace), workspace);
  }

  async function open(kind, input, {archiveOptions, guard = () => {}}: { archiveOptions?:object; guard?:()=>void } = {}) {
    const workspace = P.fs.mkdtempSync(path.join(P.fs.realpathSync(os.tmpdir()), 'desket-role-editor-'));
    let draft, originalSource;
    try {
      const target = path.join(workspace, 'contents');
      if (kind === 'new') {
        const {data} = readPNG(input.file);
        const characterId = input.characterId || 'local.character-' + randomUUID().slice(0, 12).replace('-', '');
        createStaticPack({root:target, data, name:input.name, characterId});
        draft = openPayload(target);
      } else if (kind === 'archive') {
        const {extract} = require('./package-archive.cjs');
        const opened = await extract(input.file, target, {...archiveOptions, validated:({manifest}) => {
          C.need(manifest.packageType === 'character', 'pkg-character-contract');
        }});
        draft = openPayload(path.join(target, 'payload'), opened.manifest);
      } else {
        const project = kind === 'project' ? Project.project(input.file) : input;
        originalSource = project.source;
        const index = project.index || await P.inventory(project.source);
        await P.copyIndexed(project.source, target, index);
        draft = openPayload(target, project.manifest);
      }
      guard();
      close();
    } catch (error) {
      P.removeOwned(path.dirname(workspace), workspace);
      throw error;
    }
    const {packageVersion} = draft.manifest;
    const editingRelease = !['new', 'project'].includes(kind);
    const version = editingRelease ? semver.inc(packageVersion, 'patch') : packageVersion;
    current = {...draft, workspace, token:randomUUID(), floor:editingRelease ? packageVersion : null, editableVersion:version,
      originalSource, privateLayers:new Set(),
      sourceName:input.sourceName || path.basename(input.file || input.source), dirty:kind === 'new', changedEntries:new Set()};
    return view();
  }

  function requireDraft(token) {
    C.need(current && token === current.token, 'pkg-selection-expired');
    return current;
  }

  function view() {
    if (!current) return null;
    const {token, manifest, appearance, rules, persona, editableVersion, sourceName, dirty} = current;
    return {token, characterId:manifest.characterId, name:manifest.name, version:editableVersion,
      description:manifest.presentation.description || '', persona:persona.defaultPersona, sourceName, dirty,
      poses:Object.entries<{bodies:Record<string,unknown>}>(appearance.composition.poses).map(([id, pose]) => ({
        id, name:rules.poseNames[id] || id, description:rules.poseDescriptions?.[id] || '',
        outfits:Object.keys(pose.bodies).map(id=>({id,name:rules.outfitNames[id] || id,
          description:rules.outfitDescriptions?.[id] || '', restricted:rules.restrictedOutfits?.includes(id) || false})),
      })), defaultPose:rules.defaults.pose, defaultOutfit:rules.defaults.outfit, canAddSitting:
        manifest.runtime.adapter==='layered-v1' && !appearance.composition.poses.sitting};
  }

  function select(draft, input) {
    const {poses, assets} = draft.appearance.composition;
    const pose = Object.hasOwn(poses, input.pose) && poses[input.pose];
    C.need(pose && Object.hasOwn(pose.bodies, input.outfit), 'pkg-input');
    return {pose, assets, body:pose.bodies[input.outfit], face:faceMappings(pose, input.outfit)};
  }

  function palette(draft, input) {
    const {pose, assets, body, face} = select(draft, input);
    const mappings = {body:body.default,shoes:body.shoes};
    if (!pose.back && !input.pose.startsWith('back-')) {
      for (const name of new Set([...eyes,...Object.keys(face.eyes)])) mappings['eyes-' + name] = face.eyes[name];
      for (const name of new Set([...families,...Object.keys(face.mouths)])) {
        const frames = face.mouths[name] || [];
        const count = families.includes(name) ? Math.max(3,frames.length) : frames.length;
        for (let index = 0; index < count; index++) mappings[name + '-' + index] = frames[index];
      }
    }
    const extras = {};
    for (const [index,id] of (body.parts || []).entries()) {
      const key = 'part:' + index;
      mappings[key] = id;
      extras[key] = {kind:'part'};
    }
    for (const kind of ['headwear','waist']) {
      const names = kind === 'headwear' ? draft.rules.headNames : draft.rules.waistNames;
      for (const [key,id] of Object.entries(pose[kind] || {})) {
        if (!id || key === 'none') continue;
        const slot = kind + ':' + key;
        mappings[slot] = id;
        extras[slot] = {kind, name:names[key] || key, outfits:draft.rules[kind+'Outfits']?.[key] || null,
          default:draft.rules.defaults[kind] === key};
      }
    }
    const restrictedOutfit = draft.rules.restrictedOutfits?.includes(input.outfit);
    const layers = Object.fromEntries([...new Set(Object.values(mappings))].flatMap(id => {
      const asset = assets[id];
      const hidden = !!(restrictedOutfit || asset?.restricted) && input.reveal !== true;
      return asset && Object.hasOwn(assets, id) ? [[id, {
        x:asset.x, y:asset.y, width:asset.width, height:asset.height, order:asset.order, file:path.basename(asset.file),
        label:asset.label || '', description:asset.description || '', restricted:!!asset.restricted, hidden,
        image:!hidden && mime.has(path.extname(asset.file).toLowerCase()),
      }]] : [];
    }));
    return {width:pose.width, height:pose.height, slots:Object.fromEntries(Object.entries(mappings).map(([key,id]) => [key,id || null])),
      layers, extras, motions:pose.motionLabelsByOutfit?.[input.outfit] || {},
      anchors:{feet:Anchors.defaults.feet,speech:Anchors.defaults.speech,
        ...Anchors.resolve(draft.appearance, {pose:input.pose,outfit:input.outfit})}};
  }

  function image(input) {
    const draft = requireDraft(input.token);
    const layer = palette(draft, input).layers;
    C.need(Object.hasOwn(layer, input.id) && layer[input.id].image, 'pkg-input');
    const file = draft.appearance.composition.assets[input.id].file;
    C.relative(file, {payload:false});
    const target = path.join(draft.source, file), token = draft.token;
    return {url:require('../window-media.cjs').url(target, mime.get(path.extname(file).toLowerCase()),
      P.read(target, pngLimit), () => current?.token === token)};
  }

  function addArt(draft, {data, width, height}) {
    const id = 'editor-' + randomUUID();
    const file = 'editor-art/' + id + '.png';
    P.directory(path.join(draft.source, 'editor-art'));
    P.writeNew(path.join(draft.source, file), data, {cleanupOnFailure:true});
    return {id, file, x:0, y:0, width, height};
  }

  function replace(input, file) {
    const draft = requireDraft(input.token);
    const {pose, assets, face} = select(draft, input);
    const {slots,extras} = palette(draft, input);
    C.need(Object.hasOwn(slots, input.slot), 'pkg-input');
    const art = readPNG(file);
    const previous = slots[input.slot] && assets[slots[input.slot]];
    const fullCanvas = art.width === pose.width && art.height === pose.height;
    const isBody = input.slot === 'body' || input.slot === 'shoes';
    const isEyes = input.slot.startsWith('eyes-');
    const family = input.slot.slice(0,input.slot.lastIndexOf('-'));
    const frame = Number(input.slot.slice(input.slot.lastIndexOf('-') + 1));
    if (isBody && !fullCanvas && (previous?.width !== art.width || previous?.height !== art.height)) {
      throw Error(`请选择 ${pose.width} × ${pose.height} 的画布 PNG，或与原底图尺寸一致的 PNG。`);
    }
    if (!isBody && !isEyes && !extras[input.slot] && Number(frame) > (face.mouths[family]?.length || 0)) {
      throw Error('请先添加同组前一张嘴型。');
    }
    const isStaticAvatar = input.slot === 'body' && input.outfit === draft.rules.defaults.outfit && input.pose === draft.rules.defaults.pose &&
      previous?.file === draft.manifest.presentation.avatar;
    const {id, ...imageAsset} = addArt(draft, art);
    const reference = previous || assets[isBody ? slots.body : isEyes ? face.eyes.neutral : face.mouths[family]?.[0] || face.mouths.neutral?.[0]];
    const rect = {x:0,y:0};
    if (reference && reference.width === art.width && reference.height === art.height) {
      rect.x = reference.x;
      rect.y = reference.y;
    } else if (!fullCanvas) {
      const local = reference && (reference.width !== pose.width || reference.height !== pose.height);
      const centerX = local ? reference.x + reference.width / 2 : pose.width / 2;
      const centerY = local ? reference.y + reference.height / 2 : pose.height * (isEyes ? 0.22 : 0.3);
      rect.x = Math.round(centerX - art.width / 2);
      rect.y = Math.round(centerY - art.height / 2);
    }
    assets[id] = {...previous, ...imageAsset, ...rect, label:previous?.label || input.slot,
      category:extras[input.slot]?.kind || (isBody?'body':isEyes?'eyes':'mouth'), pose:input.pose, outfit:input.outfit,
      order:previous?.order ?? (isBody?10:isEyes?20:30), restricted:previous?.restricted || draft.rules.restrictedOutfits?.includes(input.outfit) || false};
    if (isStaticAvatar) draft.manifest.presentation.avatar = imageAsset.file;
    bindLayer(draft,input,id);
    return changedPalette(draft,input);
  }

  function bindLayer(draft,input,id) {
    const {pose,body,face} = select(draft,input);
    if (input.slot === 'body' || input.slot === 'shoes') {
      body[input.slot === 'body' ? 'default' : 'shoes'] = id;
    } else if (input.slot.startsWith('part:')) {
      body.parts[Number(input.slot.slice(5))] = id;
    } else if (input.slot.startsWith('headwear:') || input.slot.startsWith('waist:')) {
      const split = input.slot.indexOf(':');
      pose[input.slot.slice(0,split)][input.slot.slice(split+1)] = id;
    } else if (input.slot.startsWith('eyes-')) {
      pose.runtimeEyesByOutfit ??= inheritFace(pose, 'runtimeEyes');
      putInOutfit(pose.runtimeEyesByOutfit, input.outfit, face.eyes)[input.slot.slice(5)] = id;
    } else {
      pose.runtimeMouthsByOutfit ??= inheritFace(pose, 'runtimeMouths');
      const mouth = putInOutfit(pose.runtimeMouthsByOutfit, input.outfit, face.mouths);
      const split = input.slot.lastIndexOf('-');
      const family = input.slot.slice(0,split);
      const frame = Number(input.slot.slice(split+1));
      if (!Object.hasOwn(mouth,family)) mouth[family] = [];
      mouth[family][frame] = id;
    }
    draft.privateLayers.add(id);
  }

  function move(input) {
    const draft = requireDraft(input.token);
    const {assets,pose} = select(draft,input);
    const {slots} = palette(draft,input);
    const {slot,point} = input;
    C.need(Object.hasOwn(slots,slot) && slots[slot] && slots[slot] === input.id, 'pkg-input');
    const previous = assets[input.id];
    C.need(Number.isFinite(point?.x) && Number.isFinite(point?.y) && point.x > -previous.width &&
      point.y > -previous.height && point.x < pose.width && point.y < pose.height, 'pkg-input');
    if (previous.x === point.x && previous.y === point.y) return palette(draft,input);
    const id = draft.privateLayers.has(input.id) ? input.id : 'editor-' + randomUUID();
    assets[id] = {...previous, x:point.x, y:point.y, pose:input.pose, outfit:input.outfit};
    if (id !== input.id) bindLayer(draft,input,id);
    return changedPalette(draft,input);
  }

  function changedPalette(draft,input) {
    draft.changedEntries.add('appearance');
    draft.dirty = true;
    return palette(draft, input);
  }

  function wardrobe(input, file) {
    const draft = requireDraft(input.token);
    const {pose,body,face,assets} = select(draft,input);
    const {rules} = draft;
    const {operation,kind,slot,restricted=false,description=''} = input;
    const result = (selection=input,selected='') => {
      draft.changedEntries.add('appearanceRules');
      const next = changedPalette(draft,selection);
      return {draft:view(),palette:next,outfit:selection.outfit,slot:selected};
    };
    if (operation==='detach') {
      const {extras,slots}=palette(draft,input);
      C.need((slot==='shoes'||Object.hasOwn(extras,slot)) && slots[slot] && slots[slot]===input.id,'pkg-input');
      if (slot==='shoes') {
        delete body.shoes;
        return result();
      }
      const key=slot.slice(slot.indexOf(':')+1);
      const {kind}=extras[slot];
      if (kind==='part') body.parts.splice(Number(key),1);
      else {
        delete pose[kind][key];
        if (!Object.values(draft.appearance.composition.poses).some(other=>other[kind]?.[key])) {
          delete (kind==='headwear'?rules.headNames:rules.waistNames)[key];
          delete rules[kind+'Outfits']?.[key];
          if (rules.defaults[kind]===key) rules.defaults[kind]='none';
        }
      }
      return result();
    }
    const name = input.name?.trim();
    C.need(typeof name==='string' && name.length && name.length<=60 && !/[\x00-\x1f]/.test(name) &&
      typeof description==='string' && description.length<=240 && typeof restricted==='boolean','pkg-input');
    if (operation==='duplicate') {
      const id = input.key || 'outfit-' + randomUUID().slice(0,8);
      C.need(/^[a-z][a-z0-9-]{0,59}$/.test(id) && !Object.hasOwn(pose.bodies,id) && !Object.hasOwn(Object.prototype,id),'pkg-input');
      const sourceRestricted = rules.restrictedOutfits.includes(input.outfit);
      C.need(!sourceRestricted || restricted,'pkg-input');
      if (Object.hasOwn(rules.outfitNames,id)) {
        C.need(rules.restrictedOutfits.includes(id)===restricted,'pkg-input');
      } else {
        rules.outfitNames[id] = name;
        (rules.outfitDescriptions ??= {})[id] = description;
        if (restricted) rules.restrictedOutfits.push(id);
      }
      pose.bodies[id] = structuredClone(body);
      if (!pose.back && !input.pose.startsWith('back-')) {
        pose.runtimeEyesByOutfit ??= inheritFace(pose,'runtimeEyes');
        pose.runtimeMouthsByOutfit ??= inheritFace(pose,'runtimeMouths');
        pose.runtimeEyesByOutfit[id] = structuredClone(Object.fromEntries(Object.entries(face.eyes).filter(([,value])=>value!==undefined)));
        pose.runtimeMouthsByOutfit[id] = structuredClone(Object.fromEntries(Object.entries(face.mouths).filter(([,value])=>value!==undefined)));
      }
      if (pose.motionLabelsByOutfit?.[input.outfit]) pose.motionLabelsByOutfit[id] = structuredClone(pose.motionLabelsByOutfit[input.outfit]);
      draft.privateLayers.clear();
      return result({...input,outfit:id});
    }
    if (operation==='add') {
      C.need(['headwear','waist','part'].includes(kind),'pkg-input');
      const key = input.key || kind+'-'+randomUUID().slice(0,8);
      const names = kind==='headwear' ? rules.headNames : rules.waistNames;
      if (kind!=='part') C.need(/^[a-z][a-z0-9-]{0,59}$/.test(key) && key!=='none' && !Object.hasOwn(Object.prototype,key) &&
        !Object.hasOwn(pose[kind],key),'pkg-input');
      const {id,...art} = addArt(draft,readPNG(file));
      const offset = kind==='headwear' ? 0.12 : kind==='waist' ? 0.56 : 0.5;
      art.x = Math.round((pose.width-art.width)/2);
      art.y = art.height===pose.height ? 0 : Math.round((pose.height-art.height)*offset);
      assets[id] = {...art, label:name, description, category:kind, pose:input.pose, outfit:input.outfit,
        order:kind==='part'?15:40, restricted:restricted || rules.restrictedOutfits.includes(input.outfit)};
      draft.privateLayers.add(id);
      if (kind==='part') {
        const index = (body.parts ??= []).push(id)-1;
        return result(input,'part:'+index);
      }
      pose[kind][key] = id;
      names[key] ??= name;
      return result(input,kind+':'+key);
    }
    C.need(operation==='properties','pkg-input');
    if (kind==='pose') {
      rules.poseNames[input.pose]=name;
      (rules.poseDescriptions ??= {})[input.pose]=description;
      return result();
    }
    if (kind==='outfit') {
      C.need(!restricted || input.outfit!==rules.defaults.outfit,'pkg-input');
      rules.outfitNames[input.outfit]=name;
      (rules.outfitDescriptions ??= {})[input.outfit]=description;
      rules.restrictedOutfits=rules.restrictedOutfits.filter(id=>id!==input.outfit);
      if (restricted) rules.restrictedOutfits.push(input.outfit);
      return result();
    }
    if (kind==='motion') {
      C.need(['idle','talk','sleep','eat'].includes(input.motion),'pkg-input');
      const labels = (pose.motionLabelsByOutfit ??= {});
      (labels[input.outfit] ??= {})[input.motion]={name,description};
      return result();
    }
    const {slots,extras}=palette(draft,input);
    C.need(kind==='layer' && Object.hasOwn(slots,slot) && slots[slot] && input.id===slots[slot] &&
      Number.isFinite(input.order) && Math.abs(input.order)<=100000,'pkg-input');
    const extra=extras[slot];
    const asset=assets[input.id];
    if (slot==='body') C.need(!restricted || !!asset.restricted,'pkg-input');
    if (extra && extra.kind!=='part') {
      const key=slot.slice(slot.indexOf(':')+1);
      const names=extra.kind==='headwear'?rules.headNames:rules.waistNames;
      C.need(input.outfits===null || Array.isArray(input.outfits) && input.outfits.length &&
        input.outfits.every(id=>Object.hasOwn(rules.outfitNames,id)),'pkg-input');
      names[key]=name;
      const outfits=(rules[extra.kind+'Outfits'] ??= {});
      if (input.outfits===null) delete outfits[key];
      else outfits[key]=[...new Set(input.outfits)];
      if (input.default===true) rules.defaults[extra.kind]=key;
      else if (rules.defaults[extra.kind]===key) rules.defaults[extra.kind]='none';
    }
    const id=draft.privateLayers.has(input.id)?input.id:'editor-'+randomUUID();
    assets[id]={...asset,label:name,description,order:input.order,restricted};
    if (id!==input.id) bindLayer(draft,input,id);
    return result(input,slot);
  }

  function inheritFace(pose, key) {
    return Object.fromEntries(Object.keys(pose.bodies).map(outfit=>[outfit,structuredClone(pose[key] || {})]));
  }

  function putInOutfit(mapping, outfit, fallback) {
    if (!Object.hasOwn(mapping, outfit)) Object.defineProperty(mapping, outfit, {
      value:structuredClone(Object.fromEntries(Object.entries(fallback).filter(([,value])=>value!==undefined))),
      enumerable:true, configurable:true, writable:true,
    });
    return mapping[outfit];
  }

  function addSitting(input, file) {
    const draft = requireDraft(input.token);
    const {poses, assets} = draft.appearance.composition;
    C.need(!poses.sitting && draft.manifest.runtime.adapter === 'layered-v1', 'pkg-input');
    const outfit = draft.rules.defaults.outfit;
    const {id,...art} = addArt(draft, readPNG(file));
    assets[id] = {...art, label:'坐姿', category:'body', pose:'sitting', outfit, order:10, restricted:false};
    poses.sitting = {width:art.width, height:art.height, contentTop:0, bodies:{[outfit]:{default:id}},
      headwear:{}, waist:{}, eyes:{}, mouths:{}, expressionEyes:{}, expressionMouths:{}, runtimeEyes:{}, runtimeMouths:{neutral:[]}, runtimeEffects:{}};
    draft.manifest.capabilities.poses.push('sitting');
    draft.rules.poseNames.sitting = '坐姿';
    draft.interaction.regions.sitting = structuredClone(draft.interaction.regions.standing);
    draft.interaction.fallbackParts.sitting = draft.interaction.fallbackParts.standing;
    for (const entry of ['appearance','appearanceRules','interactionRules']) draft.changedEntries.add(entry);
    draft.dirty = true;
    return view();
  }

  function anchor(input) {
    const draft = requireDraft(input.token);
    select(draft, input);
    C.need(['feet','speech'].includes(input.key), 'pkg-input');
    draft.appearance = Anchors.set(draft.appearance, {level:'outfit',pose:input.pose,outfit:input.outfit}, input.key, input.point);
    draft.changedEntries.add('appearance');
    draft.dirty = true;
    return palette(draft, input);
  }

  function saveDetails(input) {
    const draft = requireDraft(input.token);
    const {name, version, description, persona} = input;
    C.need(typeof name === 'string' && name.trim() && name.length <= 60 &&
      typeof version === 'string' && semver.valid(version) === version &&
      (!draft.floor || semver.gt(version,draft.floor)) &&
      typeof description === 'string' && description.length <= 240 && !/[\x00-\x1f]/.test(description) &&
      typeof persona === 'string' && persona.trim() && persona.length <= 20000, 'pkg-input');
    if (name === draft.manifest.name && version === draft.editableVersion &&
        description === (draft.manifest.presentation.description || '') && persona === draft.persona.defaultPersona) return view();
    if (name !== draft.manifest.name) {
      draft.manifest.name = draft.profile.name = name;
      draft.changedEntries.add('profile');
    }
    if (description !== (draft.manifest.presentation.description || '')) {
      if (description) draft.manifest.presentation.description = description;
      else delete draft.manifest.presentation.description;
    }
    if (persona !== draft.persona.defaultPersona) {
      draft.persona.defaultPersona = persona;
      draft.changedEntries.add('persona');
    }
    draft.editableVersion = version;
    draft.dirty = true;
    return view();
  }

  function prepare(draft) {
    draft.manifest.packageVersion = draft.editableVersion;
    if (draft.changedEntries.has('appearanceRules') && !draft.manifest.entrypoints.appearanceRules) {
      draft.manifest.entrypoints.appearanceRules = 'editor-rules-' + randomUUID() + '.json';
    }
    validateManifest(draft.manifest);
    const docs = {appearance:draft.appearance, appearanceRules:draft.rules, interactionRules:draft.interaction,
      profile:draft.profile, persona:draft.persona};
    for (const entry of draft.changedEntries) {
      const file = draft.manifest.entrypoints[entry];
      if (file) P.atomic(path.join(draft.source, file), asJSON(docs[entry]));
    }
    P.atomic(path.join(draft.source, 'character-pack.json'), asJSON(draft.manifest));
    const pack = new CharacterPack(draft.source);
    pack.validate();
    const {fileIndex: _oldIndex, ...published} = draft.published;
    const manifest = {...published, name:draft.manifest.name, version:draft.editableVersion};
    return {source:draft.source, manifest};
  }

  async function saveProject(token, output, guard) {
    const draft = requireDraft(token);
    checkOutput(draft, output);
    const project = prepare(draft);
    const planned = await Project.check(project);
    const payload = path.join(path.dirname(output), path.basename(output, path.extname(output)) + '.assets');
    P.safe(output, {missing:true});
    P.safe(payload, {missing:true});
    C.need(!P.fs.existsSync(output) && !P.fs.existsSync(payload) && !P.contained(draft.workspace, output), 'pkg-output-exists');
    guard();
    P.fs.mkdirSync(payload);
    try {
      await P.copyIndexed(project.source, payload, planned.index);
      guard();
      P.writeNew(output, C.bytes({format:'pet-package-manager-project',version:1,source:path.basename(payload),manifest:project.manifest}),
        {cleanupOnFailure:true});
      draft.dirty = false;
      return {fileName:path.basename(output)};
    } catch (error) {
      P.removeOwned(path.dirname(payload), payload);
      throw error;
    }
  }

  async function exportPack(token, output, options) {
    const draft = requireDraft(token);
    checkOutput(draft, output);
    const project = prepare(draft);
    options.guard?.();
    const result = await Project.pack(project, {output, ...options});
    draft.dirty = false;
    return {...result, fileName:path.basename(output)};
  }

  function checkOutput(draft, output) {
    C.need(!P.contained(draft.workspace, output) &&
      (!draft.originalSource || !P.contained(draft.originalSource,output)), 'pkg-output');
  }

  return {open, close, view, palette:input=>palette(requireDraft(input.token),input), image, replace, addSitting,
    anchor, move, wardrobe, saveDetails, saveProject, exportPack};
}

module.exports = {makeCharacterEditor};
