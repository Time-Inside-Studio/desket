// @ts-nocheck — Legacy browser script or shared CommonJS module.
/* oxlint-disable eslint/no-unused-vars */
import { createAppearanceSelection } from '../core/appearance-selection';
(function (root, factory) {
  const node = desketCommonJS;
  const expression = node ? require('./expression.js') : root.DesketExpression;
  function faceMappings(info, outfit) {
    function forOutfit(base, outfits) {
      if (!outfits) return base || {};
      return Object.hasOwn(outfits, outfit) ? outfits[outfit] : { neutral: base?.neutral };
    }
    return {
      eyes: forOutfit(info.runtimeEyes, info.runtimeEyesByOutfit),
      mouths: forOutfit(info.runtimeMouths, info.runtimeMouthsByOutfit),
    };
  }
  const createComposition = (options = {}) => factory(options, faceMappings);
  // Legacy callers retain one context. Only using that compatibility API may
  // resolve the active pack; importing or creating an explicit context never does.
  let legacy;
  const api = {
    createComposition,
    faceMappings,
    initializeLegacy(options) {
      const next = createComposition({ expression, ...options });
      legacy?.dispose();
      legacy = next;
      return legacy;
    },
  };
  function current() {
    return (
      legacy ||
      (legacy = createComposition({
        expression,
        rules: node ? require('./character-pack.cjs').active().read('appearanceRules') : undefined,
      }))
    );
  }
  const shape = createComposition({ expression });
  for (const key of Object.keys(shape))
    Object.defineProperty(api, key, { enumerable: true, get: () => current()[key] });
  shape.dispose();
  module.exports = api;
})(
  typeof globalThis !== 'undefined' ? globalThis : this,
  function ({ expression: E, rules: initialRules }, faceMappings) {
    const rigs = new Set();
    let disposed = false;
    // Transient previews may be dropped by old callers without dispose(). Keep
    // weak registrations so context-wide invalidation does not retain their art.
    function releaseRigs() {
      for (const ref of rigs) {
        ref.deref()?.dispose();
        rigs.delete(ref);
      }
    }
    const selection = createAppearanceSelection(initialRules, releaseRigs);
    const {
      configure,
      resolve,
      resolveEdit,
      poseSettings,
      restricted,
      projectRestricted,
      dispose: releaseSelection,
    } = selection;
    function configureManifest(manifest) {
      if (manifest.characterRules) configure(manifest.characterRules.appearance);
      return manifest;
    }
    function dispose() {
      if (disposed) return;
      disposed = true;
      releaseSelection();
    }
    function faceIds(bundle, face = {}, preview) {
      const info = bundle.info;
      if (info.back) return [];
      face = E.selected(face, bundle.settings);
      const manual = face.emotion !== 'sleep' && bundle.settings?.expression === 'custom' && !face.dialogueActive;
      const eye = String(face.eyes || 'eyes-neutral').replace(/^eyes-/, ''),
        mouth = String(face.mouth || 'mouth-neutral').replace(/^mouth-/, '');
      const match = mouth.match(/^(.*?)(?:-([12]))?$/),
        family = match[1] === 'talk' ? 'neutral' : match[1],
        frame = Number(match[2] || 0);
      const blush =
        preview || manual ? info.runtimeBlush : info.expressionBlush?.[face.blushVariant] || info.runtimeBlush;
      const { eyes: runtimeEyes, mouths: runtimeMouths } = faceMappings(info, bundle.settings.outfit);
      return [
        (preview && info.eyes[preview.eyes]) ||
          (manual && info.expressionEyes?.[bundle.settings.expressionEyes]) ||
          runtimeEyes[manual ? 'neutral' : eye] ||
          runtimeEyes.neutral,
        (preview && info.mouths[preview.mouth]) ||
          (manual && info.expressionMouths?.[bundle.settings.expressionMouth]) ||
          runtimeMouths[manual ? 'neutral' : family]?.[frame] ||
          runtimeMouths.neutral?.[0],
        (preview ? preview.blush : manual ? bundle.settings.expressionBlush : face.blush) ? blush : null,
      ].filter(Boolean);
    }
    function faceFamily(bundle, face = {}, preview) {
      face = E.selected(face, bundle.settings);
      const ids = faceIds(bundle, face, preview);
      if (bundle.info.back || preview) return ids;
      const mouth =
        bundle.settings?.expression === 'custom' && !face.dialogueActive
          ? 'neutral'
          : String(face.mouth || 'mouth-neutral')
              .replace(/^mouth-/, '')
              .replace(/-[12]$/, '');
      const { mouths: runtimeMouths } = faceMappings(bundle.info, bundle.settings.outfit);
      return [...new Set([...ids, ...(runtimeMouths[mouth] || runtimeMouths.neutral || [])])];
    }
    function effectLayers(manifest, bundle, effects = {}, now = Date.now()) {
      if (bundle.suppressEffects || (bundle.edit && !effectsCompatible(bundle))) return [];
      const mapping = bundle.info.runtimeEffects || {},
        settings = bundle.settings;
      const activity = Math.max(0, Math.min(1, ((effects?.activityUntil || 0) - now) / 2000));
      const reaction = (effects?.faceUntil || 0) > now ? 1 : 0;
      // Body sweat already includes the face drop; do not paint that drop twice.
      const body = mapping[settings.outfit],
        layers = [];
      if (body && activity) layers.push({ id: body, opacity: activity });
      if (mapping.face && !(body && activity) && Math.max(reaction, activity) > 0)
        layers.push({ id: mapping.face, opacity: Math.max(reaction, activity) });
      return layers.filter(({ id }) => {
        const asset = manifest.composition.assets[id];
        return asset && !bundle.blocked?.[id] && (!asset.restricted || settings.adultMode);
      });
    }
    function effectsCompatible(bundle) {
      if (!bundle.edit) return true;
      const layers = bundle.edit.states?.[0]?.layers || [],
        body = layers.find((l) => l.slot === 'body');
      const effects = new Set(Object.values(bundle.info.runtimeEffects || {}));
      if (layers.some((l) => l.visible !== false && l.frames?.some((id) => effects.has(id)))) return false;
      return (
        !!body &&
        body.visible !== false &&
        (body.follow ||
          (body.frames?.length === 1 &&
            Object.values(bundle.info.bodies[bundle.settings.outfit] || {}).includes(body.frames[0]))) &&
        !body.x &&
        !body.y &&
        (body.scale ?? 1) === 1 &&
        !body.rotation &&
        (body.opacity ?? 1) === 1 &&
        layers.every((l) => l.frames?.length <= 1)
      );
    }
    const editSlots = {
      body: '身体／服饰',
      eyes: '眼睛',
      mouth: '嘴形',
      blush: '脸红',
      headwear: '头饰',
      waist: '腰部配件',
    };
    function slotIds(bundle, face = {}, preview, loadedFace) {
      const { info, settings } = bundle,
        ids = loadedFace || faceIds(bundle, face, preview);
      return {
        body: bundle.body,
        eyes: ids[0],
        mouth: ids[1],
        blush: ids[2],
        headwear: bundle.ids.includes(info.headwear[settings.headwear]) ? info.headwear[settings.headwear] : null,
        waist: bundle.ids.includes(info.waist[settings.waist]) ? info.waist[settings.waist] : null,
      };
    }
    function editLayers(project, bundle, face = {}, preview, loadedFace) {
      const slots = slotIds(bundle, face, preview, loadedFace);
      return project.states[0].layers.flatMap((layer) => {
        if (!layer.follow) return [layer];
        const asset = slots[layer.slot];
        return asset ? [{ ...layer, frames: [asset] }] : [];
      });
    }
    function editLayerPlacement(project, info, layer, asset) {
      const facial = ['eyes', 'mouth', 'blush'].includes(layer.slot);
      const poseCanvas = project.width === info.width && project.height === info.height;
      if (facial && layer.follow && !layer.x && !layer.y && poseCanvas && asset) {
        return { facial, x: asset.x + asset.width / 2, y: asset.y + asset.height / 2 };
      }
      return { facial, x: project.width / 2 + layer.x, y: project.height / 2 + layer.y };
    }
    function assetFile(manifest, id) {
      const asset = manifest.composition.assets[id];
      if (asset) return asset.file;
      throw new Error('素材索引不存在：' + id);
    }
    class ImageStore {
      constructor(load, limit = 64) {
        this.load = load;
        this.limit = limit;
        this.cache = new Map();
      }
      get(file) {
        if (this.cache.has(file)) {
          const entry = this.cache.get(file);
          this.cache.delete(file);
          this.cache.set(file, entry);
          return entry;
        }
        const promise = Promise.resolve().then(() => this.load(file));
        this.cache.set(file, promise);
        promise.catch(() => {
          if (this.cache.get(file) === promise) this.cache.delete(file);
        });
        while (this.cache.size > this.limit) this.cache.delete(this.cache.keys().next().value);
        return promise;
      }
    }
    class Rig {
      constructor(manifest, load, onWarning = () => {}) {
        if (disposed) throw new Error('外观上下文已释放');
        this.manifest = manifest;
        this.store = new ImageStore(load);
        this.onWarning = onWarning;
        this.serial = 0;
        this.bundle = null;
        this.key = '';
        this.disposed = false;
        for (const ref of rigs) if (!ref.deref()) rigs.delete(ref);
        this.contextRef = new WeakRef(this);
        rigs.add(this.contextRef);
      }
      image(file) {
        return this.disposed ? Promise.reject(new Error('外观绘制已释放')) : this.store.get(file);
      }
      async loadIds(ids) {
        return Object.fromEntries(
          await Promise.all(ids.map(async (id) => [id, await this.image(assetFile(this.manifest, id))])),
        );
      }
      update(state, pose) {
        if (this.disposed) return Promise.resolve();
        const requested = pose || (state.sleeping ? 'sitting' : state.renderPose || state.settings.pose);
        const settings =
          (this.manifest.composition.poses[requested]?.bodies[state.settings.outfit] &&
            poseSettings(state.appearanceEdits, state.settings, requested)) ||
          state.settings;
        const selected = resolve(this.manifest, settings, settings.pose);
        const editFor = (candidate) =>
          resolveEdit(state.appearanceEdits, settings, candidate.settings.outfit, candidate.pose);
        const blocked = state.settings.adultMode ? {} : state.appearanceEdits?.assetPrivacy || {},
          allowed = (id) =>
            !blocked[id] && (state.settings.adultMode || !this.manifest.composition.assets[id]?.restricted);
        const suppressEffects = !!state.sleeping || !!state.bathSession || state.settings.mode === 'custom';
        const key = JSON.stringify([selected.pose, selected.settings, editFor(selected), blocked, suppressEffects]);
        if (key === this.key) return this.pending;
        this.key = key;
        const serial = ++this.serial;
        this.error = null;
        if (this.bundle) {
          this.bundle.suppressEffects = suppressEffects;
          if (
            (restricted(this.bundle.settings) && !restricted(selected.settings)) ||
            (projectRestricted(state.appearanceEdits, this.bundle.edit) && !selected.settings.adultMode) ||
            [...Object.keys(this.bundle.images), ...Object.keys(this.bundle.effectImages || {})].some(
              (id) => !allowed(id),
            )
          )
            this.bundle = null;
          else {
            this.bundle.blocked = blocked;
            this.bundle.settings.adultMode = selected.settings.adultMode;
          }
        }
        this.pending = (async () => {
          const load = async (candidate) => {
            if (!allowed(candidate.body)) throw new Error('身体素材已标记为成人内容');
            const images = await this.loadIds([candidate.body, ...faceFamily(candidate).filter(allowed)]),
              failed = [];
            await Promise.all(
              candidate.ids
                .filter((id) => id !== candidate.body && allowed(id))
                .map(async (id) => {
                  try {
                    Object.assign(images, await this.loadIds([id]));
                  } catch {
                    failed.push(id);
                  }
                }),
            );
            let edit = editFor(candidate),
              editAssets = [];
            if (edit) {
              try {
                editAssets = [
                  ...new Set(
                    edit.states[0].layers
                      .filter((l) => l.visible)
                      .flatMap((l) => l.frames)
                      .filter(allowed),
                  ),
                ];
                Object.assign(images, await this.loadIds(editAssets));
              } catch {
                edit = null;
                editAssets = [];
                if (serial === this.serial && !this.disposed) {
                  this.key = '';
                  this.onWarning('修改版图层加载失败，已保留此服饰的原作外观；请在工坊检查图片。');
                }
              }
            }
            return {
              ...candidate,
              images,
              blocked,
              face: faceIds(candidate).map((id) => (allowed(id) ? id : null)),
              faceKey: '',
              failed,
              edit,
              editAssets,
              suppressEffects,
              effectImages: {},
              effectPending: new Map(),
              effectRetry: new Map(),
            };
          };
          try {
            let bundle;
            try {
              bundle = await load(selected);
            } catch (e) {
              if (serial !== this.serial || this.disposed) return;
              this.onWarning('身体或表情素材加载失败，已尝试普通工作服。');
              bundle = await load(
                resolve(
                  this.manifest,
                  {
                    ...selected.settings,
                    outfit: selection.defaults.outfit,
                    headwear: 'none',
                    waist: 'none',
                    shoes: false,
                    adultMode: false,
                  },
                  'standing',
                ),
              );
              bundle.fallback = true;
            }
            if (serial !== this.serial || this.disposed) return;
            this.bundle = bundle;
            if (bundle.failed.length) {
              this.key = '';
              this.onWarning('部分配件未能加载，已暂时省略，可重新应用以重试。');
            }
            if (bundle.fallback) this.key = '';
          } catch (e) {
            if (serial === this.serial && !this.disposed) {
              this.error = e;
              this.key = '';
              this.bundle = null;
              this.onWarning('普通工作服也未能加载，请检查素材。');
            }
          }
        })();
        return this.pending;
      }
      ensureFace(bundle, face, preview) {
        const allowed = (id) =>
            !bundle.blocked?.[id] && (bundle.settings.adultMode || !this.manifest.composition.assets[id]?.restricted),
          ids = faceIds(bundle, face, preview).filter(allowed),
          key = ids.join(':');
        if (ids.every((id) => bundle.images[id])) {
          bundle.face = faceIds(bundle, face, preview).map((id) => (allowed(id) ? id : null));
          const keep = new Set([
            ...bundle.ids,
            ...(bundle.editAssets || []),
            ...faceFamily(bundle, face, preview),
            ...faceFamily(bundle),
          ]);
          for (const id of Object.keys(bundle.images)) if (!keep.has(id)) delete bundle.images[id];
          return;
        }
        if (bundle.faceKey === key) return;
        bundle.faceKey = key;
        this.loadIds(faceFamily(bundle, face, preview).filter(allowed))
          .then((images) => {
            if (this.bundle !== bundle || this.disposed) return;
            Object.assign(bundle.images, images);
            bundle.faceKey = '';
          })
          .catch(() => {
            if (this.bundle !== bundle || this.disposed) return;
            bundle.faceKey = '';
            bundle.retryAt = Date.now() + 2000;
            if (!bundle.faceWarning) {
              bundle.faceWarning = true;
              this.onWarning('表情素材暂时不可用，保留已加载表情并稍后重试。');
            }
          });
      }
      ensureEffects(bundle, layers, now = Date.now()) {
        return Promise.all(
          layers.map(({ id }) => {
            if (bundle.effectImages[id] || now < (bundle.effectRetry.get(id) || 0)) return;
            if (bundle.effectPending.has(id)) return bundle.effectPending.get(id);
            const pending = this.loadIds([id])
              .then((images) => {
                if (this.bundle === bundle && !this.disposed) Object.assign(bundle.effectImages, images);
              })
              .catch(() => {
                if (this.bundle !== bundle || this.disposed) return;
                bundle.effectRetry.set(id, now + 2000);
                if (!bundle.effectWarning) {
                  bundle.effectWarning = true;
                  this.onWarning('汗水特效暂时不可用，已省略，不影响人物显示。');
                }
              })
              .finally(() => bundle.effectPending.delete(id));
            bundle.effectPending.set(id, pending);
            return pending;
          }),
        );
      }
      draw(ctx, x, y, width, height, face, preview, bundle = this.bundle, effects = {}, now = Date.now()) {
        if (this.disposed) return;
        face = E.selected(face, bundle?.settings);
        if (face?.faceUntil) effects = { ...effects, faceUntil: Math.max(effects?.faceUntil || 0, face.faceUntil) };
        if (!bundle) return;
        if (!bundle.retryAt || Date.now() >= bundle.retryAt) this.ensureFace(bundle, face, preview);
        if (bundle.edit) {
          const project = bundle.edit,
            s = project.states[0],
            frame = Math.floor((Date.now() / 1000) * s.fps);
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(width / project.width, height / project.height);
          for (const layer of editLayers(project, bundle, face, preview, bundle.face)) {
            if (!layer.visible) continue;
            const id = layer.frames[frame % layer.frames.length];
            const image = bundle.images[id];
            if (!image) continue;
            const center = editLayerPlacement(project, bundle.info, layer, this.manifest.composition.assets[id]);
            ctx.save();
            ctx.translate(center.x, center.y);
            ctx.rotate((layer.rotation * Math.PI) / 180);
            ctx.scale(layer.scale, layer.scale);
            ctx.globalAlpha *= layer.opacity;
            ctx.drawImage(image, -image.width / 2, -image.height / 2);
            ctx.restore();
          }
          ctx.restore();
          const layers = effectLayers(this.manifest, bundle, effects, now);
          this.ensureEffects(bundle, layers, now);
          for (const { id, opacity } of layers) {
            const image = bundle.effectImages[id],
              a = this.manifest.composition.assets[id];
            if (!image) continue;
            ctx.save();
            ctx.globalAlpha *= opacity;
            ctx.drawImage(
              image,
              x + (a.x / bundle.info.width) * width,
              y + (a.y / bundle.info.height) * height,
              (a.width / bundle.info.width) * width,
              (a.height / bundle.info.height) * height,
            );
            ctx.restore();
          }
          return;
        }
        const layers = effectLayers(this.manifest, bundle, effects, now);
        this.ensureEffects(bundle, layers, now);
        const items = [...bundle.ids, ...bundle.face]
          .filter((id) => bundle.images[id])
          .map((id) => ({ id, opacity: 1, image: bundle.images[id] }));
        for (const layer of layers)
          if (bundle.effectImages[layer.id]) items.push({ ...layer, image: bundle.effectImages[layer.id] });
        items.sort(
          (a, b) => this.manifest.composition.assets[a.id].order - this.manifest.composition.assets[b.id].order,
        );
        for (const { id, opacity, image } of items) {
          const a = this.manifest.composition.assets[id];
          if (opacity < 1) {
            ctx.save();
            ctx.globalAlpha *= opacity;
          }
          ctx.drawImage(
            image,
            x + (a.x / bundle.info.width) * width,
            y + (a.y / bundle.info.height) * height,
            (a.width / bundle.info.width) * width,
            (a.height / bundle.info.height) * height,
          );
          if (opacity < 1) ctx.restore();
        }
      }
      dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.serial++;
        this.bundle = null;
        this.key = '';
        this.store.cache.clear();
        rigs.delete(this.contextRef);
      }
    }
    return Object.assign(selection, {
      configureManifest,
      dispose,
      faceIds,
      faceFamily,
      effectLayers,
      effectsCompatible,
      editSlots,
      editLayers,
      editLayerPlacement,
      assetFile,
      ImageStore,
      Rig,
    });
  },
);
