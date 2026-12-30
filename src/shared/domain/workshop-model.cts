type WorkshopTrigger = '' | 'idle' | 'walk' | 'sit' | 'sleep' | 'drag';
type WorkshopLayer = {
  id: string;
  name: string;
  frames: string[];
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  slot?: string;
  follow?: boolean;
};
type WorkshopState = { id: string; name: string; trigger: WorkshopTrigger; fps: number; layers: WorkshopLayer[] };
type WorkshopOutfit = {
  version: 1;
  id: string;
  name: string;
  width: number;
  height: number;
  restricted: boolean;
  states: WorkshopState[];
};
type WorkshopProject = WorkshopOutfit | WorkshopState;
type WorkshopCanvasContext = {
  clearRect(x: number, y: number, width: number, height: number): void;
  save(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  globalAlpha: number;
  drawImage(image: { width: number; height: number }, x: number, y: number): void;
  restore(): void;
};
type WorkshopApi = {
  triggers: Readonly<Record<Exclude<WorkshopTrigger, ''>, string>>;
  clone<T>(value: T): T;
  id(): string;
  layer(asset: string, name?: string): WorkshopLayer;
  state(name?: string, trigger?: WorkshopTrigger): WorkshopState;
  outfit(name?: string): WorkshopOutfit;
  duplicate<T extends WorkshopProject>(value: T): T;
  frameCount(state: WorkshopState): number;
  validate(raw: WorkshopOutfit, hasAsset?: (asset: string) => boolean): WorkshopOutfit;
  plan(raw: WorkshopOutfit): Array<{ id: string; trigger: Exclude<WorkshopTrigger, ''>; fps: number; count: number }>;
  draw(
    ctx: WorkshopCanvasContext,
    project: Pick<WorkshopOutfit, 'width' | 'height'>,
    state: WorkshopState,
    frame: number,
    images: Map<string, { width: number; height: number }>,
  ): void;
};

(function (root: typeof globalThis, factory: () => WorkshopApi) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else Reflect.set(root, 'DesketWorkshopModel', api);
})(globalThis, function () {
  const triggers: Readonly<Record<Exclude<WorkshopTrigger, ''>, string>> = Object.freeze({
    idle: '待机',
    walk: '行走',
    sit: '坐下',
    sleep: '睡眠',
    drag: '拖动',
  });
  const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  const id = (): string => globalThis.crypto.randomUUID();
  function layer(asset: string, name = '新图层'): WorkshopLayer {
    return {
      id: id(),
      name: name.slice(0, 80),
      frames: [asset],
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      opacity: 1,
      visible: true,
    };
  }
  function state(name = '新状态', trigger: WorkshopTrigger = ''): WorkshopState {
    return { id: id(), name, trigger, fps: 8, layers: [] };
  }
  function outfit(name = '新服饰'): WorkshopOutfit {
    return { version: 1, id: id(), name, width: 502, height: 760, restricted: false, states: [state('待机', 'idle')] };
  }
  function duplicate<T extends WorkshopProject>(value: T): T {
    const copy = clone(value);
    copy.id = id();
    copy.name = copy.name.slice(0, 74) + ' · 副本';
    if ('states' in copy)
      copy.states = copy.states.map((s) => ({ ...s, id: id(), layers: s.layers.map((l) => ({ ...l, id: id() })) }));
    else copy.layers = copy.layers.map((l) => ({ ...l, id: id() }));
    return copy;
  }
  function frameCount(s: WorkshopState): number {
    return Math.max(1, ...s.layers.filter((l) => l.visible).map((l) => l.frames.length));
  }
  function validate(raw: WorkshopOutfit, hasAsset: (asset: string) => boolean = () => true): WorkshopOutfit {
    const fail = (message: string): never => {
      throw new Error(message);
    };
    const text = (value: string, max: number): boolean =>
      typeof value === 'string' && value.trim().length > 0 && value.length <= max;
    const number = (value: number, min: number, max: number): boolean =>
      Number.isFinite(value) && value >= min && value <= max;
    const uuid = (value: string): boolean => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
    if (
      !raw ||
      JSON.stringify(raw).length > 4 * 1024 * 1024 ||
      raw.version !== 1 ||
      !uuid(raw.id) ||
      !text(raw.name, 80)
    )
      fail('服饰名称或项目格式无效，项目不得超过 4 MB。');
    if (![raw.width, raw.height].every((n) => Number.isInteger(n) && number(n, 16, 2048)))
      fail('画布尺寸须为 16–2048 像素。');
    if (
      typeof raw.restricted !== 'boolean' ||
      !Array.isArray(raw.states) ||
      !raw.states.length ||
      raw.states.length > 64
    )
      fail('每套服饰需要 1–64 个状态。');
    const ids = new Set(),
      bindings = new Set();
    let references = 0;
    for (const s of raw.states) {
      if (
        !s ||
        !uuid(s.id) ||
        ids.has(s.id) ||
        !text(s.name, 80) ||
        !(s.trigger === '' || Object.hasOwn(triggers, s.trigger))
      )
        fail('状态名称、标识或动作绑定无效。');
      ids.add(s.id);
      if (s.trigger && bindings.has(s.trigger)) fail('同一桌宠动作不能绑定多个状态。');
      if (s.trigger) bindings.add(s.trigger);
      if (!Number.isInteger(s.fps) || !number(s.fps, 1, 24) || !Array.isArray(s.layers) || s.layers.length > 64)
        fail('状态最多 64 层，帧率须为 1–24。');
      for (const l of s.layers) {
        if (!l || !uuid(l.id) || ids.has(l.id) || !text(l.name, 80)) fail('图层名称或标识无效。');
        ids.add(l.id);
        if (
          (l.slot !== undefined && !['body', 'eyes', 'mouth', 'blush', 'headwear', 'waist'].includes(l.slot)) ||
          (l.follow !== undefined && typeof l.follow !== 'boolean') ||
          (l.follow && !l.slot)
        )
          fail('图层自动切换设置无效。');
        if (!Array.isArray(l.frames) || !l.frames.length || l.frames.length > 64) fail('每层需要 1–64 张 PNG。');
        references += l.frames.length;
        if (references > 4096) fail('项目图片引用过多，请拆分服饰。');
        if (!l.frames.every((a) => typeof a === 'string' && hasAsset(a))) fail('项目引用了缺失或不可用的图片。');
        if (
          !number(l.x, -8192, 8192) ||
          !number(l.y, -8192, 8192) ||
          !number(l.scale, 0.01, 10) ||
          !number(l.rotation, -360, 360) ||
          !number(l.opacity, 0, 1) ||
          typeof l.visible !== 'boolean'
        )
          fail('图层变换参数无效。');
      }
    }
    return clone(raw);
  }
  function plan(
    raw: WorkshopOutfit,
  ): Array<{ id: string; trigger: Exclude<WorkshopTrigger, ''>; fps: number; count: number }> {
    const mapped = raw.states.filter((s) => s.trigger);
    if (!mapped.some((s) => s.trigger === 'idle')) throw new Error('应用前请将一个状态绑定为待机。');
    if (mapped.some((s) => !s.layers.some((l) => l.visible))) throw new Error('已绑定状态必须包含可见图层。');
    if (mapped.reduce((n, s) => n + frameCount(s), 0) > 64)
      throw new Error('应用动作包最多 64 帧，请减少绑定状态或帧数。');
    return mapped.map((s) => ({
      id: s.id,
      trigger: s.trigger as Exclude<WorkshopTrigger, ''>,
      fps: s.fps,
      count: frameCount(s),
    }));
  }
  // Transforms use canvas-centred image pivots; preview and exported frames share this path.
  function draw(
    ctx: WorkshopCanvasContext,
    project: Pick<WorkshopOutfit, 'width' | 'height'>,
    s: WorkshopState,
    frame: number,
    images: Map<string, { width: number; height: number }>,
  ): void {
    ctx.clearRect(0, 0, project.width, project.height);
    for (const l of s.layers) {
      if (!l.visible) continue;
      const image = images.get(l.frames[frame % l.frames.length]);
      if (!image) throw new Error('图层图片尚未加载。');
      ctx.save();
      ctx.translate(project.width / 2 + l.x, project.height / 2 + l.y);
      ctx.rotate((l.rotation * Math.PI) / 180);
      ctx.scale(l.scale, l.scale);
      ctx.globalAlpha = l.opacity;
      ctx.drawImage(image, -image.width / 2, -image.height / 2);
      ctx.restore();
    }
  }
  return { triggers, clone, id, layer, state, outfit, duplicate, frameCount, validate, plan, draw };
});
