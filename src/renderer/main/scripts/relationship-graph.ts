// @ts-nocheck — Vendor 2D/3D graph instances are dynamically loaded at runtime.
/* oxlint-disable unicorn/no-useless-fallback-in-spread */
import { localizedGraphName, localizedGraphNotice, localizedGraphRole } from '../../shared/graph-display.mts';
import { graphText, type GraphSelector } from '../../shared/graph-text';
import {
  GRAPH_CATEGORIES,
  graphStore,
  type GraphCategoryKey,
  type GraphClaim,
  type GraphEditorField,
  type GraphRelationFilter,
} from '../graph-state';
import { notify } from '../platform/notifications';

const KIND_NAMES: Record<string, GraphSelector> = {
  background: ($) => $['graph-identity-and-background'],
  trait: ($) => $['graph-personality-and-actions'],
  experience: ($) => $['graph-experiences-and-verified-facts'],
  world: ($) => $['graph-world-and-setting'],
  note: ($) => $['graph-personal-notes'],
};

const CATEGORY_NAMES: Record<GraphCategoryKey, GraphSelector> = {
  family: ($) => $['graph-family'],
  work: ($) => $['graph-work'],
  story: ($) => $['graph-story'],
  social: ($) => $['graph-hometown-old-acquaintances'],
  local: ($) => $['graph-local-edits'],
  other: ($) => $['graph-other'],
};

const ASSOCIATION_NAMES: Record<string, GraphSelector> = {
  declared: ($) => $['graph-declared-in-pack'],
  reviewed: ($) => $['graph-reviewed-mapping'],
  manual: ($) => $['graph-manually-linked'],
  pending: ($) => $['graph-link-awaiting-confirmation'],
  stale: ($) => $['graph-link-no-longer-valid'],
  installed: ($) => $['graph-character-pack-identity'],
  canon: ($) => $['graph-original-material'],
};

function primaryCategoryOf(edge, activeFilter: GraphRelationFilter): GraphCategoryKey {
  if (activeFilter !== 'all') return activeFilter;
  const first = (edge?.categories || ['other'])[0];
  return first in CATEGORY_NAMES ? (first as GraphCategoryKey) : 'other';
}

function reducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createGraphController(root: HTMLElement, { session, target }, vendor = {}) {
  const api = {
    read: window.platform.graph,
    write: (input) => window.platform.graph('write', input),
  };

  const getStage = () => root.querySelector<HTMLElement>('#stage');
  const getGraph2d = () => root.querySelector<HTMLElement>('#graph2d');
  const getGraph3d = () => root.querySelector<HTMLElement>('#graph3d');

  function readPalette() {
    const style = getComputedStyle(root);
    const value = (name: string) => style.getPropertyValue(name).trim();
    const fontFamily = style.fontFamily || "Geist, 'Microsoft YaHei UI', sans-serif";
    return {
      fontFamily,
      canvas: value('--graph-canvas') || '#f9f9fb',
      nodeFill: value('--graph-node-fill') || '#ffffff',
      fallbackFill: value('--graph-node-fallback-fill') || '#f1f1f4',
      fallbackText: value('--graph-node-fallback-text') || '#4b4b53',
      label: value('--graph-label') || '#1c1c21',
      dimLabel: value('--graph-label-dim') || '#8a8a95',
      secondaryLabel: value('--graph-label-secondary') || '#63636b',
      edgeLabel: value('--graph-edge-label') || '#1c1c21',
      installed: value('--graph-node-installed') || '#0088ff',
      person: value('--graph-node-person') || '#138077',
      background: value('--graph-node-background') || '#84699e',
      edges: Object.fromEntries(
        GRAPH_CATEGORIES.map(({ key }) => [key, value(`--graph-edge-${key}`) || '#7d8791']),
      ) as Record<GraphCategoryKey, string>,
    };
  }

  let palette = readPalette();
  let groups: Array<{ id: string; name: string }> = [];
  let currentGroupId = '';
  let searchQuery = '';
  let spoilersEnabled = false;
  let graph = null;
  let selected: string | null = null;
  let detailEdgeId: string | null = null;
  let detailBackground = null;
  // Default to calm 2D focus on selection; user can explicitly toggle 3D or double-click a node.
  let flat = true;
  let labels = false;
  let closed = false;
  let epoch = 0;
  let detailEpoch = 0;
  let renderEpoch = 0;
  let queue = Promise.resolve();
  let g2 = null;
  let g3 = null;
  let unavailable3d = false;
  let busy = true;
  let statusText = '';
  let engineError: string | null = null;
  let viewSaveError: string | null = null;

  const sprites = new Map();
  const textures = new Set();
  const viewports = new Map();
  const state = {
    ready: false,
    view: 'overview',
    disposed: false,
    renderers: { two: false, three: false },
    error: null as string | null,
  };

  let draft = null;
  let saving = false;
  let editorError: string | null = null;
  let choiceResolve = null;
  let restoreCamera = null;
  let hoverEdge = null;
  let hoverPointer = null;
  let hoverFrame = 0;
  let resizeFrame = 0;
  let pointerDown = null;
  let lastPointerMoved = false;
  let relationFilter: GraphRelationFilter = 'all';
  let positions = {};
  let savedView = null;
  let spatialView = null;
  let hiddenSelection: string | null = null;
  let viewTimer = null;
  let viewDirty = false;
  let viewQueue = Promise.resolve();
  let layoutWorker = null;
  let layoutResolve = null;
  let layoutToken = 0;
  let restoringView = false;
  let editorVersion = 0;
  let relationVersion = 0;
  let hoveredRelation = null;
  let refreshing = false;

  const avatarCache = new Map<string, string>();
  const circularAvatarCache = new Map<string, string>();
  const circularAvatarPending = new Set<string>();
  let avatarRefreshTimer: ReturnType<typeof setTimeout> | undefined;

  function clearAvatarCache() {
    for (const url of avatarCache.values()) URL.revokeObjectURL(url);
    avatarCache.clear();
  }

  function nextFrame() {
    return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }

  const nodeById = (id: string | null | undefined) => (id ? graph?.nodes.find((n) => n.id === id) : undefined);
  const displayName = (node) => (node ? localizedGraphName(node, window.desketI18n?.language || 'zh-CN') : '');
  const graphNotice = (value) => localizedGraphNotice(value, graphText);
  const nameData = (node) => ({
    name: node.name,
    localizedNames: node.localizedNames,
    userNameOverride: !!node.profileEdit?.fields?.name,
  });

  const shownEdges = () =>
    graph?.edges.filter((e) => relationFilter === 'all' || (e.categories || ['other']).includes(relationFilter)) || [];

  const edgeColor = (e) => palette.edges[primaryCategoryOf(e, relationFilter)] || palette.edges.other;

  const near = (id: string) =>
    new Set([id, ...shownEdges().filter((e) => e.source === id || e.target === id).flatMap((e) => [e.source, e.target])]);

  const three = () => !!selected && !flat && !unavailable3d;

  const color = (n) => (n.background ? palette.background : n.installed ? palette.installed : palette.person);

  function avatar(node) {
    if (node.avatar) return node.avatar;
    const initial = (displayName(node) || '?').codePointAt(0) ?? 63;
    const cacheKey = `${initial}:${palette.fallbackFill}:${palette.fallbackText}`;
    if (!avatarCache.has(cacheKey)) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><circle cx="40" cy="40" r="39" fill="${palette.fallbackFill}"/><text x="40" y="51" fill="${palette.fallbackText}" text-anchor="middle" font-family="Geist,Microsoft YaHei UI,sans-serif" font-weight="600" font-size="30">&#${initial};</text></svg>`;
      avatarCache.set(cacheKey, URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
    }
    return avatarCache.get(cacheKey)!;
  }

  function canvasAvatar(node): { src: string; circular: boolean } {
    if (!node.avatar) return { src: avatar(node), circular: true };
    const cached = circularAvatarCache.get(node.avatar);
    if (cached) return { src: cached, circular: true };
    if (!circularAvatarPending.has(node.avatar)) {
      circularAvatarPending.add(node.avatar);
      const img = new Image();
      img.onload = () => {
        circularAvatarPending.delete(node.avatar);
        if (closed) return;
        const size = 96;
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        const scale = Math.max(size / Math.max(img.width, 1), size / Math.max(img.height, 1));
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
        try {
          circularAvatarCache.set(node.avatar, c.toDataURL('image/png'));
          clearTimeout(avatarRefreshTimer);
          avatarRefreshTimer = setTimeout(() => {
            if (!closed && state.ready && !three() && g2 && graph) {
              void render(false);
            }
          }, 40);
        } catch {
          // Keep original source if canvas export is unavailable.
        }
      };
      img.onerror = () => {
        circularAvatarPending.delete(node.avatar);
      };
      img.src = node.avatar;
    }
    return { src: node.avatar, circular: false };
  }

  function computeAvailableCategories() {
    if (!graph) return [];
    const counts = new Map<GraphCategoryKey, number>();
    for (const edge of graph.edges) {
      const cats = (edge.categories?.length ? edge.categories : ['other']) as GraphCategoryKey[];
      for (const cat of cats) {
        if (cat in CATEGORY_NAMES) counts.set(cat, (counts.get(cat) || 0) + 1);
      }
    }
    return GRAPH_CATEGORIES.filter(({ key }) => (counts.get(key) || 0) > 0).map(({ key }) => ({
      key,
      count: counts.get(key) || 0,
    }));
  }

  function publishWorkbench() {
    if (closed) return;
    root.setAttribute('aria-busy', busy ? 'true' : 'false');
    const spatial = three();
    const activeData = spatial && g3 ? g3.graphData() : { nodes: graph?.nodes || [], links: shownEdges() };
    const selectedNode = nodeById(selected);
    const activeEdge = detailEdgeId ? graph?.edges.find((e) => e.id === detailEdgeId) : null;
    const activeEdgeTitle = activeEdge
      ? `${displayName(nodeById(activeEdge.source))} ↔ ${displayName(nodeById(activeEdge.target))}`
      : null;
    const reviewCount = graph ? graph.profileReview.length + (graph.relationReview?.length || 0) : 0;
    const coverage = graph
      ? `${graphNotice(graph.coverage)} ${graphText(
          ($) => $['graph-person-edits-and-views-are-stored-in-platform-data-and-are-excluded-from-single-character-backups'],
        )}`
      : '';
    graphStore.workbench.publish({
      busy,
      ready: state.ready,
      groups,
      groupId: graph?.groupId || currentGroupId,
      groupName: graph?.groupName || groups.find((g) => g.id === currentGroupId)?.name || '',
      search: searchQuery,
      spoilers: spoilersEnabled,
      relationFilter,
      availableCategories: computeAvailableCategories(),
      viewMode: spatial ? '3d' : '2d',
      canUse3d: !unavailable3d,
      edgeLabels: labels,
      layoutRunning: !!layoutWorker,
      selectedId: selected,
      selectedName: selectedNode ? displayName(selectedNode) : null,
      selectedEdgeId: activeEdge?.id || null,
      selectedEdgeTitle: activeEdgeTitle,
      nodeCount: activeData.nodes.length,
      edgeCount: activeData.links.length,
      reviewCount,
      relationEditable: !!graph?.relationEditable,
      coverage,
      statusText,
      engineError,
      viewSaveError,
    });
  }

  function setStatus(value: string) {
    statusText = value;
    publishWorkbench();
  }

  function captureView() {
    if (!graph) return null;
    if (g2 && !three()) {
      for (const n of graph.nodes) {
        const p = g2.getElementPosition(n.id);
        if (p) positions[n.id] = { point: [p[0], p[1]], fixed: positions[n.id]?.fixed || false };
      }
      viewports.set(graph.groupId, { zoom: g2.getZoom(), position: g2.getViewportByCanvas([0, 0]).slice(0, 2) });
    }
    if (g3 && three()) {
      const c = g3.cameraPosition();
      const t = g3.controls().target;
      spatialView = {
        camera: [c.x, c.y, c.z],
        target: [t.x, t.y, t.z],
        positions: {
          ...(spatialView?.positions || {}),
          ...Object.fromEntries(g3.graphData().nodes.map((n) => [n.id, [n.x, n.y, n.z]])),
        },
      };
    }
    return {
      groupId: graph.groupId,
      positions: structuredClone(positions),
      viewport: viewports.get(graph.groupId) || null,
      spatial: spatialView,
      selected: selected || hiddenSelection,
      flat,
      spoilers: spoilersEnabled,
    };
  }

  function viewChanged() {
    if (restoringView || closed || !graph) return;
    viewDirty = true;
    clearTimeout(viewTimer);
    viewTimer = setTimeout(() => {
      flushView().catch((error) => {
        const message = `${graphText(($) => $['graph-could-not-save-view'])} ${error.message}`;
        viewSaveError = message;
        setStatus(message);
        notify(message, true);
      });
    }, 650);
  }

  async function flushView() {
    clearTimeout(viewTimer);
    if (!graph || closed) return;
    const value = captureView();
    if (!viewDirty && savedView && JSON.stringify(savedView) === JSON.stringify(value)) return viewQueue;
    const input = { session, action: 'view-save', groupId: graph.groupId, value };
    viewDirty = false;
    const task = viewQueue
      .catch(() => {})
      .then(async () => {
        const result = await api.write(input);
        if (result?.error) throw Error(result.error);
        savedView = value;
        if (viewSaveError) {
          viewSaveError = null;
          publishWorkbench();
        }
      });
    viewQueue = task;
    try {
      await task;
    } catch (error) {
      viewDirty = true;
      throw error;
    }
  }

  async function leave() {
    if (closed) return true;
    if (!(await mayLeave())) return false;
    try {
      if (graph) await queue.catch(() => {});
      await flushView();
      return true;
    } catch (error) {
      const message = `${graphText(($) => $['graph-could-not-save-view'])} ${(error as Error).message}`;
      viewSaveError = message;
      setStatus(message);
      notify(message, true);
      return false;
    }
  }

  function cancelLayout() {
    layoutToken++;
    if (layoutWorker) {
      layoutWorker.terminate();
      layoutWorker = null;
    }
    layoutResolve?.();
    layoutResolve = null;
    publishWorkbench();
  }

  function arrange(reset = false) {
    busy = false;
    cancelLayout();
    const token = layoutToken;
    const locked = reset ? [] : Object.keys(positions);
    if (reset) {
      for (const n of graph?.nodes || []) {
        if (!positions[n.id]?.fixed) delete positions[n.id];
      }
    }
    if (!graph?.nodes.length) {
      publishWorkbench();
      return Promise.resolve();
    }
    const missing = graph.nodes.some((n) => !positions[n.id]);
    if (!missing && !reset) {
      publishWorkbench();
      return Promise.resolve();
    }
    setStatus(graphText(($) => $['graph-calculating-layout-you-can-cancel-or-switch-categories']));
    return new Promise<void>((resolve) => {
      layoutResolve = resolve;
      const worker = new Worker('graph-layout-worker.js');
      layoutWorker = worker;
      publishWorkbench();
      const finish = (result) => {
        if (token !== layoutToken) return;
        if (result) positions = result;
        worker.terminate();
        layoutWorker = null;
        layoutResolve = null;
        publishWorkbench();
        resolve();
      };
      worker.onmessage = (event) => finish(event.data.positions);
      worker.onerror = () => finish(null);
      worker.postMessage({
        nodes: graph.nodes.map((n) => ({ id: n.id, name: n.name })),
        locked,
        edges: graph.edges.map((e) => ({ source: e.source, target: e.target })),
        positions,
        token,
      });
    });
  }

  async function read(command: string, input = {}) {
    const result = await api.read(command, { ...input, session });
    if (result?.error) throw Error(result.error);
    if (closed) throw Error(graphText(($) => $['graph-view-closed']));
    return result;
  }

  function graphLabel(text: string) {
    const label = document.createElement('span');
    label.textContent = text;
    return label;
  }

  // --- Draft & Editor State Management ---

  const draftDirty = () => !!draft && JSON.stringify(draft.patch) !== draft.initial;

  const draftInput = () => {
    if (!draft) return null;
    if (draft.type === 'relation') {
      const sorted = [draft.displayA, draft.displayB].sort();
      const swapped = sorted[0] !== draft.displayA;
      const attitudes = swapped
        ? [draft.patch.attitudes[1] || '', draft.patch.attitudes[0] || '']
        : [draft.patch.attitudes[0] || '', draft.patch.attitudes[1] || ''];
      return {
        session,
        action: 'relation-save',
        groupId: draft.groupId,
        a: sorted[0],
        b: sorted[1],
        revision: draft.revision,
        patch: { ...structuredClone(draft.patch), attitudes },
      };
    }
    return {
      session,
      action: 'save',
      groupId: draft.groupId,
      nodeId: draft.nodeId,
      anchor: draft.anchor,
      revision: draft.revision,
      patch: structuredClone(draft.patch),
    };
  };

  function question(title: string, text: string, showSave = false): Promise<'cancel' | 'discard' | 'save'> {
    if (choiceResolve) return Promise.resolve('cancel');
    graphStore.choiceModal.publish({
      title,
      text,
      showSave,
      discardLabel: showSave ? ($) => $['graph-discard-changes'] : ($) => $['graph-confirm'],
      cancelLabel: showSave ? ($) => $['graph-continue-editing'] : ($) => $['graph-cancel'],
    });
    return new Promise((resolve) => {
      choiceResolve = resolve;
    });
  }

  function resolveChoice(answer: 'cancel' | 'discard' | 'save') {
    graphStore.choiceModal.publish(null);
    const resolve = choiceResolve;
    choiceResolve = null;
    resolve?.(answer);
  }

  function finishEditor() {
    draft = null;
    editorError = null;
    graphStore.profileEditor.publish(null);
    graphStore.relationEditor.publish(null);
  }

  async function mayLeave() {
    if (saving) return false;
    if (!draft) return true;
    if (!draftDirty()) {
      finishEditor();
      return true;
    }
    const answer = await question(
      graphText(($) => $['graph-unsaved-information']),
      graphText(($) => $['graph-save-to-continue-or-discard-these-changes-cancel-keeps-the-current-draft']),
      true,
    );
    if (answer === 'save') return saveDraft();
    if (answer === 'discard') {
      finishEditor();
      return true;
    }
    return false;
  }

  function conditionLines(item) {
    return [
      item.conditionStatus,
      item.conditions?.length
        ? graphText(($) => $['graph-story-conditions-source-conditions-do-not-mean-this-story-occurred'], {
            conditions: item.conditions.join('、'),
          })
        : null,
    ].filter(Boolean);
  }

  const editorField = (
    id: string,
    label: GraphSelector,
    value: string,
    max: number,
    update: (next: string) => void,
    options: Partial<GraphEditorField> = {},
  ): GraphEditorField => ({
    id,
    label,
    value,
    max,
    ...options,
    change(next: string) {
      update(next);
      publishActiveEditor();
    },
  });

  function publishProfileEditor(focus?: string) {
    if (!draft || draft.type !== 'profile') return;
    const n = draft.node;
    const patch = draft.patch;
    const fields: GraphEditorField[] = [
      editorField(
        'name',
        ($) => $['graph-display-name'],
        patch.fields.name || n.original.name,
        100,
        (value) => {
          if (value === n.original.name) delete patch.fields.name;
          else patch.fields.name = value;
        },
        { required: true },
      ),
      editorField(
        'aliases',
        ($) => $['graph-additional-aliases-one-per-line-original-names-remain-searchable'],
        (patch.fields.aliases || []).join('\n'),
        3000,
        (value) => {
          const aliases = [
            ...new Set(
              value
                .split(/[\n,，、]+/)
                .map((s) => s.trim())
                .filter(Boolean),
            ),
          ];
          if (aliases.length) patch.fields.aliases = aliases;
          else delete patch.fields.aliases;
        },
        { multiline: true },
      ),
      editorField(
        'role',
        ($) => $['graph-identity-summary'],
        patch.fields.role || n.original.role,
        600,
        (value) => {
          if (value === n.original.role) delete patch.fields.role;
          else patch.fields.role = value;
        },
        { multiline: true, required: true },
      ),
    ];

    const additions = patch.additions.map((item) => ({
      id: item.id,
      kind: item.kind,
      change(kind: string) {
        item.kind = kind;
        publishProfileEditor();
      },
      fields: [
        editorField('title', ($) => $['graph-title'], item.title, 160, (value) => {
          item.title = value;
        }),
        editorField(
          'text',
          ($) => $['graph-information'],
          item.text,
          6000,
          (value) => {
            item.text = value;
          },
          { multiline: true, required: true },
        ),
      ],
      remove() {
        patch.additions = patch.additions.filter((row) => row.id !== item.id);
        editorVersion++;
        publishProfileEditor();
      },
    }));

    const originals = n.original.details.map((item) => {
      const match = patch.changes.find((change) => change.key === item.editKey && change.signature === item.editSignature);
      let hidden = !!match?.hidden;
      let text = match?.text ?? item.text;
      function update() {
        patch.changes = patch.changes.filter(
          (change) => change.key !== item.editKey || change.signature !== item.editSignature,
        );
        if (hidden || text !== item.text) {
          patch.changes.push({
            key: item.editKey,
            signature: item.editSignature,
            original: { title: item.title, text: item.text },
            ...(text !== item.text ? { text } : {}),
            ...(hidden ? { hidden: true } : {}),
          });
        }
        publishProfileEditor();
      }
      return {
        id: item.editKey,
        text: item.text,
        source: `${graphText(($) => $['graph-source'])} ${item.characterName || graphText(($) => $['graph-character-pack'])} · ${item.version || ''}`,
        conditions: conditionLines(item),
        heading:
          (match?.hidden ? `${graphText(($) => $['graph-hidden'])} ` : match?.text ? `${graphText(($) => $['graph-edited'])} ` : '') +
          `${item.characterName || graphText(($) => $['graph-character-pack'])} · ${item.title || (KIND_NAMES[item.kind] ? graphText(KIND_NAMES[item.kind]) : item.kind || '')} · ${item.text.slice(0, 34)}`,
        hidden: {
          value: hidden,
          change(next: boolean) {
            hidden = next;
            update();
          },
        },
        field: editorField(
          'text',
          ($) => $['graph-local-revision'],
          text,
          6000,
          (value) => {
            text = value;
            update();
          },
          { multiline: true },
        ),
      };
    });

    const stale = patch.changes.filter(
      (change) => !n.original.details.some((item) => item.editKey === change.key && item.editSignature === change.signature),
    ).length;

    graphStore.profileEditor.publish({
      title: graphText(($) => $['graph-edit-information-for'], { name: displayName(n) }),
      version: editorVersion,
      dirty: draftDirty(),
      saving,
      canRestore: !!n.userEdited,
      error: editorError,
      fields,
      additions,
      originals,
      kinds: KIND_NAMES,
      stale,
      focus,
      add() {
        const id = crypto.randomUUID();
        patch.additions.push({ id, kind: 'note', title: graphText(($) => $['graph-personal-notes']), text: '' });
        editorVersion++;
        publishProfileEditor(id);
      },
    });
  }

  function configureRelationDraft(personA: string, personB: string) {
    if (!draft || draft.type !== 'relation' || !graph) return;
    draft.displayA = personA;
    draft.displayB = personB;
    const sorted = [personA, personB].sort();
    draft.a = sorted[0];
    draft.b = sorted[1];
    const edge = graph.edges.find((e) => sorted.every((id) => [e.source, e.target].includes(id)));
    const hidden = !!edge?.hiddenLocal;
    const old = edge?.relationEdit;
    const swapped = sorted[0] !== personA;
    const baseAttitudes = old
      ? swapped
        ? [old.attitudes[1] || '', old.attitudes[0] || '']
        : [old.attitudes[0] || '', old.attitudes[1] || '']
      : [edge?.attitudes?.[personA] || '', edge?.attitudes?.[personB] || ''];
    draft.patch = {
      label: old?.label || edge?.label || '',
      attitudes: baseAttitudes,
      notes: old?.notes || '',
      spoiler: old?.spoiler || false,
    };
    draft.initial = JSON.stringify(draft.patch);
    draft.existing = !!old;
    draft.hidden = hidden;
    editorError = hidden
      ? graphText(($) => $['graph-this-relationship-contains-hidden-local-edits-enable-spoilers-to-edit-it'])
      : null;
    relationVersion++;
    publishRelationEditor();
  }

  function publishRelationEditor() {
    if (!draft || draft.type !== 'relation' || !graph) return;
    const nodeA = nodeById(draft.displayA);
    const nodeB = nodeById(draft.displayB);
    if (!nodeA || !nodeB) return;
    const pairNodes = [nodeA, nodeB];
    const fields: GraphEditorField[] = [
      editorField(
        'label',
        ($) => $['graph-relationship-name-summary'],
        draft.patch.label,
        120,
        (value) => {
          draft.patch.label = value;
        },
        { required: true },
      ),
      ...pairNodes.map((fromNode, index) => {
        const toNode = pairNodes[1 - index];
        return editorField(
          `attitude-${index}`,
          ($) => $['graph-attitude'],
          draft.patch.attitudes[index] || '',
          6000,
          (value) => {
            draft.patch.attitudes[index] = value;
          },
          {
            multiline: true,
            direction: fromNode.id,
            labelKey: ($) => $['graph-attitude'],
            labelNames: { from: nameData(fromNode), to: nameData(toNode) },
          },
        );
      }),
      editorField(
        'notes',
        ($) => $['graph-notes'],
        draft.patch.notes,
        6000,
        (value) => {
          draft.patch.notes = value;
        },
        { multiline: true },
      ),
    ];

    graphStore.relationEditor.publish({
      version: relationVersion,
      dirty: draftDirty(),
      saving,
      canRestore: !!draft.existing,
      canSave: !draft.hidden && draft.displayA !== draft.displayB,
      error: editorError,
      people: graph.nodes.map((n) => ({
        id: n.id,
        name: displayName(n),
        avatar: avatar(n),
        installed: !!n.installed,
      })),
      personA: draft.displayA,
      personB: draft.displayB,
      fields,
      spoiler: {
        value: !!draft.patch.spoiler,
        disabled: !spoilersEnabled,
        change(checked: boolean) {
          draft.patch.spoiler = checked;
          publishRelationEditor();
        },
      },
    });
  }

  function publishActiveEditor() {
    if (!draft) return;
    if (draft.type === 'relation') publishRelationEditor();
    else publishProfileEditor();
  }

  async function openProfileEditor(nodeId?: string) {
    const targetId = nodeId || selected;
    const n = nodeById(targetId);
    if (!n || !graph?.editable) return;
    if (draft && !(await mayLeave())) return;
    const p = n.profileEdit;
    draft = {
      type: 'profile',
      node: structuredClone(n),
      nodeId: n.id,
      groupId: graph.groupId,
      anchor: n.editAnchor,
      revision: graph.revision,
      patch: structuredClone({ fields: p.fields, additions: p.additions, changes: p.changes }),
    };
    draft.initial = JSON.stringify(draft.patch);
    editorError = null;
    editorVersion++;
    publishProfileEditor();
  }

  async function openRelationEditor(a?: string, b?: string) {
    if (!graph?.relationEditable || !(await mayLeave())) return;
    const ns = graph.nodes;
    if (ns.length < 2) return;
    const personA = a && nodeById(a) ? a : selected && nodeById(selected) ? selected : ns[0].id;
    const personB = b && nodeById(b) && b !== personA ? b : ns.find((n) => n.id !== personA)?.id || ns[0].id;
    draft = {
      type: 'relation',
      groupId: graph.groupId,
      revision: graph.revision,
      patch: {},
    };
    configureRelationDraft(personA, personB);
  }

  async function changeRelationPair(nextA: string, nextB: string) {
    if (!draft || draft.type !== 'relation' || saving) return;
    if (nextA === draft.displayA && nextB === draft.displayB) return;
    if (draftDirty()) {
      const answer = await question(
        graphText(($) => $['graph-unsaved-information']),
        graphText(($) => $['graph-save-to-continue-or-discard-these-changes-cancel-keeps-the-current-draft']),
        true,
      );
      if (answer === 'cancel') return;
      if (answer === 'save') {
        const saved = await saveDraft();
        if (!saved) return;
        await openRelationEditor(nextA, nextB);
        return;
      }
    }
    configureRelationDraft(nextA, nextB);
  }

  async function swapRelationPair() {
    if (!draft || draft.type !== 'relation' || saving) return;
    if (!draftDirty()) {
      configureRelationDraft(draft.displayB, draft.displayA);
      return;
    }
    // Swap live unsaved pair order seamlessly without losing edits!
    const oldA = draft.displayA;
    draft.displayA = draft.displayB;
    draft.displayB = oldA;
    draft.patch.attitudes = [draft.patch.attitudes[1] || '', draft.patch.attitudes[0] || ''];
    relationVersion++;
    publishRelationEditor();
  }

  async function saveDraft() {
    if (!draft || saving) return false;
    const isRelation = draft.type === 'relation';
    const pairIds = isRelation ? [draft.a, draft.b] : null;
    saving = true;
    editorError = null;
    publishActiveEditor();
    try {
      const result = await api.write(draftInput());
      if (result?.error) throw Error(result.error);
      const groupId = draft.groupId;
      finishEditor();
      await load(groupId, true);
      if (isRelation && pairIds) {
        const edge = graph?.edges.find((e) => pairIds.every((id) => [e.source, e.target].includes(id)));
        if (edge) showDetails(edge);
      }
      const successMsg = graphText(
        isRelation
          ? ($) => $['graph-relationship-and-attitudes-saved-for-the-relationship-graph-only']
          : ($) => $['graph-character-information-saved-for-the-relationship-graph-only'],
      );
      setStatus(successMsg);
      notify(successMsg);
      return true;
    } catch (error) {
      editorError = graphText(
        ($) => $['graph-the-draft-remains-on-this-page-copy-its-contents-before-canceling-and-refreshing-for-review'],
        { error: (error as Error).message },
      );
      return false;
    } finally {
      saving = false;
      publishActiveEditor();
    }
  }

  async function resetProfile(nodeId: string, anchor: string) {
    const answer = await question(
      graphText(($) => $['graph-restore-pack-data']),
      graphText(
        ($) => $['graph-clear-all-local-edits-for-this-person-including-unapplied-old-revisions-original-pack-text-remains-intact'],
      ),
    );
    if (answer === 'cancel') return;
    try {
      const result = await api.write({ session, action: 'reset', groupId: graph.groupId, nodeId, anchor, revision: graph.revision });
      if (result?.error) throw Error(result.error);
      if (draft) finishEditor();
      graphStore.reviewModal.publish({ open: false, rows: [] });
      await load(graph.groupId, true);
      const msg = graphText(($) => $['graph-local-edits-cleared-original-pack-data-restored']);
      setStatus(msg);
      notify(msg);
    } catch (error) {
      const message = (error as Error).message;
      setStatus(message);
      notify(message, true);
      if (draft) {
        editorError = message;
        publishActiveEditor();
      }
    }
  }

  async function restoreDraftOriginal() {
    if (saving || !draft) return;
    if (draft.type === 'profile') {
      await resetProfile(draft.nodeId, draft.anchor);
      return;
    }
    if (!draft.existing) return;
    const answer = await question(
      graphText(($) => $['graph-restore-original-relationship']),
      graphText(
        ($) => $['graph-clear-this-pair-s-local-relationship-and-attitudes-locally-added-edges-are-removed-when-there-is-no-original-relationship'],
      ),
    );
    if (answer === 'cancel') return;
    try {
      const result = await api.write({ ...draftInput(), action: 'relation-reset' });
      if (result?.error) throw Error(result.error);
      const groupId = draft.groupId;
      finishEditor();
      await load(groupId, true);
      const msg = graphText(($) => $['graph-local-relationship-edits-cleared-original-material-preserved']);
      setStatus(msg);
      notify(msg);
    } catch (error) {
      editorError = (error as Error).message;
      publishActiveEditor();
    }
  }

  function openReviewDialog() {
    if (!graph) return;
    const rows = [...graph.profileReview, ...(graph.relationReview || [])].map((row, index) => {
      const isRel = !!row.a;
      return {
        id: index,
        heading: isRel
          ? `${graphText(($) => $['graph-relationship-awaiting-review'])} ${row.entry.label}`
          : row.entry.fields.name || row.nodeId,
        reason: row.reason,
        json: JSON.stringify(row.entry, null, 2),
        button: isRel
          ? ($) => $['graph-clear-the-old-local-relationship-for-this-pair']
          : ($) => $['graph-clear-all-local-edits-for-this-person'],
        async remove() {
          if (!isRel) return resetProfile(row.nodeId, row.entry.anchor);
          const answer = await question(
            graphText(($) => $['graph-clear-relationship-awaiting-review']),
            graphText(
              ($) => $['graph-copy-anything-you-want-to-keep-first-confirming-clears-only-this-pair-s-old-local-relationship-and-leaves-original-material-intact'],
            ),
          );
          if (answer === 'cancel') return;
          try {
            const result = await api.write({
              session,
              action: 'relation-discard-review',
              groupId: graph.groupId,
              a: row.a,
              b: row.b,
              anchors: row.entry.anchors,
              revision: graph.revision,
            });
            if (result?.error) throw Error(result.error);
            graphStore.reviewModal.publish({ open: false, rows: [] });
            await load(graph.groupId, true);
            const msg = graphText(($) => $['graph-old-local-relationship-awaiting-review-cleared']);
            setStatus(msg);
            notify(msg);
          } catch (error) {
            const message = (error as Error).message;
            setStatus(message);
            notify(message, true);
          }
        },
      };
    });
    graphStore.reviewModal.publish({ open: true, rows });
  }

  function closeReviewDialog() {
    graphStore.reviewModal.publish({ open: false, rows: [] });
  }

  // --- Hover, Tooltip & Edge Picking ---

  function relationSummary(edge, limit = 0) {
    const a = nodeById(edge.source);
    const b = nodeById(edge.target);
    if (!a || !b) return null;
    const lines = [
      [a, b],
      [b, a],
    ].map(([from, to]) => {
      const text = edge.attitudes?.[from.id] || graphText(($) => $['graph-not-provided']);
      return `${displayName(from)} → ${displayName(to)}：${limit && text.length > limit ? `${text.slice(0, limit)}…` : text}`;
    });
    return {
      title: `${displayName(a)} ↔ ${displayName(b)}`,
      label: edge.label,
      category: (edge.categories || ['other'])
        .map((c) => (CATEGORY_NAMES[c as GraphCategoryKey] ? graphText(CATEGORY_NAMES[c as GraphCategoryKey]) : c))
        .join(' · '),
      primaryCategory: primaryCategoryOf(edge, relationFilter),
      lines,
      note: edge.notes ? `${graphText(($) => $['graph-note'])} ${limit ? edge.notes.slice(0, limit) : edge.notes}` : undefined,
      edited: !!edge.userEdited,
    };
  }

  function updateTooltip(edge, event) {
    if (!edge) {
      if (hoveredRelation) {
        hoveredRelation = null;
        graphStore.tooltip.publish(null);
      }
      return;
    }
    const stageEl = getStage();
    if (!stageEl) return;
    const stage = stageEl.getBoundingClientRect();
    const p = event?.nativeEvent || event?.originalEvent || event;
    let clientX = p?.clientX;
    let clientY = p?.clientY;
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      clientX = stage.x + stage.width / 2;
      clientY = stage.y + stage.height / 2;
    }
    const summary = relationSummary(edge, 140);
    if (!summary) return;
    hoveredRelation = edge;
    graphStore.tooltip.publishSync({
      ...summary,
      pointerX: clientX - stage.x,
      pointerY: clientY - stage.y,
      stageWidth: stage.width,
      stageHeight: stage.height,
    });
  }

  function segmentDistance(p, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }

  function hoverGeometry(host: HTMLElement, event: PointerEvent | MouseEvent) {
    const rect = host.getBoundingClientRect();
    const point = [event.clientX - rect.x, event.clientY - rect.y];
    if (three()) {
      if (!g3) return null;
      const camera = g3.camera();
      const ray = new vendor.THREE.Raycaster();
      ray.setFromCamera(new vendor.THREE.Vector2((point[0] / rect.width) * 2 - 1, 1 - (point[1] / rect.height) * 2), camera);
      if (ray.intersectObjects([...sprites.values()], false).length) return { point, paths: [], overNode: true };
      const project = (p) => {
        const v = new vendor.THREE.Vector3(p.x, p.y, p.z).project(camera);
        return v.z >= -1 && v.z <= 1 ? [((v.x + 1) * rect.width) / 2, ((1 - v.y) * rect.height) / 2] : null;
      };
      const edgeIndex = new Map(graph.edges.map((e) => [e.id, e]));
      const paths = g3
        .graphData()
        .links.filter((e) => !e.background)
        .map((link) => {
          const pts = (link.__curve ? link.__curve.getPoints(32) : [link.source, link.target]).map(project);
          return { edge: edgeIndex.get(link.id), points: pts };
        })
        .filter((path) => path.edge);
      return { point, paths, overNode: false };
    }
    if (!g2) return null;
    const zoom = g2.getZoom();
    const activeEdge = detailEdgeId ? graph.edges.find((e) => e.id === detailEdgeId) : null;
    const edgeEndpoints = activeEdge ? new Set([activeEdge.source, activeEdge.target]) : null;
    const relatives = selected ? near(selected) : edgeEndpoints;
    const points = new Map(graph.nodes.map((n) => [n.id, g2.getViewportByCanvas(g2.getElementPosition(n.id))]));
    for (const n of graph.nodes) {
      const q = points.get(n.id);
      const isPrimary = n.id === selected || !!edgeEndpoints?.has(n.id);
      const radius = (isPrimary ? 30 : 26) * zoom;
      if (Math.hypot(point[0] - q[0], point[1] - q[1]) <= radius + 3) return { point, paths: [], overNode: true };
    }
    const interactiveEdges = relatives
      ? shownEdges().filter((edge) => relatives.has(edge.source) && relatives.has(edge.target))
      : shownEdges();
    return {
      point,
      paths: interactiveEdges.map((edge) => ({ edge, points: [points.get(edge.source), points.get(edge.target)] })),
      overNode: false,
    };
  }

  function clearHover() {
    if (closed) return;
    hoverEdge = null;
    hoverPointer = null;
    cancelAnimationFrame(hoverFrame);
    hoverFrame = 0;
    updateTooltip(null, null);
    graphStore.highlight.publish(null);
    for (const host of [getGraph2d(), getGraph3d()]) {
      if (host) host.style.cursor = '';
    }
  }

  function pickRelation(host: HTMLElement, event: PointerEvent | MouseEvent) {
    const geometry = hoverGeometry(host, event);
    if (!geometry) return { hit: null, overNode: false };
    let best = null;
    for (const path of geometry.paths) {
      let distance = Infinity;
      for (let i = 1; i < path.points.length; i++) {
        const a = path.points[i - 1];
        const b = path.points[i];
        if (a && b) distance = Math.min(distance, segmentDistance(geometry.point, a, b));
      }
      if (distance <= 11 && (!best || distance < best.distance - 0.5 || (Math.abs(distance - best.distance) <= 0.5 && path.edge.id < best.edge.id))) {
        best = { ...path, distance };
      }
    }
    return { hit: best, overNode: geometry.overNode };
  }

  function showHover(host: HTMLElement, event: PointerEvent | MouseEvent) {
    if (!state.ready || closed || draft || event.buttons) {
      clearHover();
      return;
    }
    const { hit, overNode } = pickRelation(host, event);
    hoverEdge = hit?.edge || null;
    updateTooltip(hoverEdge, event);
    host.style.cursor = hit || overNode ? 'pointer' : '';
    if (!hit) {
      graphStore.highlight.publish(null);
      return;
    }
    const rect = host.getBoundingClientRect();
    const points = hit.points.map((p) => p && [...p]);
    if (points.every(Boolean)) {
      const trim = three() ? 22 : 27 * g2.getZoom() + 2;
      for (const reverse of [false, true]) {
        if (reverse) points.reverse();
        let remaining = trim;
        while (points.length > 2 && remaining >= Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1])) {
          remaining -= Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]);
          points.shift();
        }
        const a = points[0];
        const b = points[1];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length) {
          const t = Math.min(0.45, remaining / length);
          points[0] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        }
        if (reverse) points.reverse();
      }
    }
    let start = true;
    let path = '';
    for (const p of points) {
      if (!p) {
        start = true;
        continue;
      }
      path += (start ? 'M' : 'L') + p[0] + ',' + p[1];
      start = false;
    }
    graphStore.highlight.publish({ width: rect.width, height: rect.height, path, stroke: edgeColor(hit.edge) });
  }

  function scheduleHover(host: HTMLElement, event: PointerEvent) {
    hoverPointer = { host, clientX: event.clientX, clientY: event.clientY, buttons: event.buttons };
    if (hoverFrame) return;
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      if (hoverPointer) showHover(hoverPointer.host, hoverPointer);
    });
  }

  const hostCleanup: Array<() => void> = [];
  for (const host of [getGraph2d(), getGraph3d()]) {
    if (!host) continue;
    const onMove = (event: PointerEvent) => {
      if (pointerDown && Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 5) {
        pointerDown.moved = true;
        lastPointerMoved = true;
      }
      scheduleHover(host, event);
    };
    const onDown = (event: PointerEvent) => {
      pointerDown = { x: event.clientX, y: event.clientY, moved: false };
      lastPointerMoved = false;
      clearHover();
    };
    const onCancel = () => {
      pointerDown = null;
      lastPointerMoved = false;
      clearHover();
    };
    const onClick = (event: MouseEvent) => {
      const down = pointerDown;
      pointerDown = null;
      const moved = !down || down.moved || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5;
      lastPointerMoved = moved;
      if (event.button !== 0 || moved || !state.ready || draft) {
        return;
      }
      const { hit } = pickRelation(host, event);
      if (hit) {
        event.stopImmediatePropagation();
        showDetails(hit.edge);
        if (!three()) void render(false);
        showHover(host, event);
      }
    };
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', clearHover);
    host.addEventListener('pointercancel', onCancel);
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('wheel', clearHover, { passive: true });
    host.addEventListener('click', onClick, true);
    hostCleanup.push(() => {
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', clearHover);
      host.removeEventListener('pointercancel', onCancel);
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('wheel', clearHover);
      host.removeEventListener('click', onClick, true);
    });
  }

  // --- Details, Evidence & Directory Publishing ---

  const textLine = (text: string, className?: string) => ({ text, className });

  function buildClaim(item, options: { title?: string; source?: string; local?: boolean; uncertain?: boolean } = {}, index = 0): GraphClaim {
    const sources = (item.sources || []).flatMap((id) => {
      const source = graph.sources[id];
      return source
        ? [{ id, label: `${source.characterName} · ${source.version} · ${source.title}`, show: () => void showSource(id) }]
        : [];
    });
    const context = [
      options.source && textLine(options.source, 'source'),
      options.local && textLine(graphText(($) => $['graph-user-edit-local-information']), 'local-label'),
      options.uncertain && textLine(graphText(($) => $['graph-this-information-retains-uncertain-wording']), 'condition'),
      ...conditionLines(item).map((text) => textLine(text, 'condition')),
    ].filter(Boolean);
    return {
      id: item.id || index,
      title: options.title,
      text: item.text,
      context,
      sources,
      original: item.original ? buildClaim(item.original) : undefined,
    };
  }

  async function showSource(id: string) {
    const revision = ++detailEpoch;
    const groupId = graph.groupId;
    const graphRevision = graph.revision;
    graphStore.evidence.publish({ loading: true });
    try {
      const result = await read('evidence', { id, groupId, revision: graphRevision });
      if (revision !== detailEpoch || closed || graph?.revision !== graphRevision) return;
      graphStore.evidence.publish({ loading: false, ...result });
    } catch (error) {
      if (revision === detailEpoch && !closed) {
        graphStore.evidence.publish({ loading: false, error: (error as Error).message });
      }
    }
  }

  function closeEvidence() {
    detailEpoch++;
    graphStore.evidence.publish(null);
  }

  function showDetails(edge?) {
    if (closed) return;
    detailEdgeId = edge?.id || null;
    detailBackground = null;
    detailEpoch++;
    graphStore.evidence.publish(null);

    if (edge) {
      const summary = relationSummary(edge);
      const a = nodeById(edge.source);
      const b = nodeById(edge.target);
      if (!summary || !a || !b) return;
      const sections = (edge.claims || [edge]).map((entry, index) => ({
        heading: entry.label,
        claims: [
          buildClaim(
            entry,
            {
              source: `${displayName(nodeById(entry.source))} → ${displayName(nodeById(entry.target))} · ${graphText(($) => $['graph-source'])} ${entry.characterName || graphText(($) => $['graph-character-pack'])} ${entry.version || ''}`,
              uncertain: entry.uncertain,
            },
            index,
          ),
        ],
      }));
      const backNode = selected ? nodeById(selected) : null;
      graphStore.inspector.publish({
        type: 'relation',
        edgeId: edge.id,
        summary,
        personA: {
          id: a.id,
          name: displayName(a),
          avatar: avatar(a),
          installed: !!a.installed,
          show: () => void selectPerson(a.id, true),
        },
        personB: {
          id: b.id,
          name: displayName(b),
          avatar: avatar(b),
          installed: !!b.installed,
          show: () => void selectPerson(b.id, true),
        },
        backPerson: backNode
          ? {
              id: backNode.id,
              name: displayName(backNode),
              show: () => {
                showDetails();
                if (!three()) void render(false);
              },
            }
          : undefined,
        attitudes: [
          { fromId: a.id, fromName: displayName(a), toName: displayName(b), text: edge.attitudes?.[a.id] || '' },
          { fromId: b.id, fromName: displayName(b), toName: displayName(a), text: edge.attitudes?.[b.id] || '' },
        ],
        hidden: !!edge.hiddenLocal,
        edit: graph.relationEditable ? () => void openRelationEditor(edge.source, edge.target) : undefined,
        sections,
      });
      publishWorkbench();
      return;
    }

    const node = nodeById(selected);
    if (!node) {
      // Context-driven inspector: auto-collapse when nothing is selected!
      graphStore.inspector.publish(null);
      publishWorkbench();
      return;
    }

    const notices = [];
    const metaLines = [];
    if (node.aliases?.length > 1) {
      metaLines.push(textLine(`${graphText(($) => $['graph-names-in-the-source'])} ${node.aliases.join('、')}`, 'source'));
    }
    const associations = [...new Set([node.associationStatus, ...(node.associations || []).map((a) => a.status)].filter(Boolean))];
    if (associations.length > 0) {
      metaLines.push(
        textLine(
          `${graphText(($) => $['graph-identity-links'])} ${associations.map((v) => (ASSOCIATION_NAMES[v] ? graphText(ASSOCIATION_NAMES[v]) : v)).join('、')}`,
          'source',
        ),
      );
    }
    if (node.entityId === 'example-work.player') {
      metaLines.push(
        textLine(
          graphText(
            ($) =>
              $[
                'graph-the-player-is-the-current-desktop-companion-user-the-following-relationships-are-shown-separately-according-to-each-character-s-settings-original-story-information-does-not-imply-that-you-experienced-it-or-change-current-relationship-progress'
              ],
          ),
          'condition',
        ),
      );
    }
    if (node.entityId === 'example-work.protagonist') {
      metaLines.push(
        textLine(
          graphText(
            ($) =>
              $[
                'graph-this-is-the-protagonist-from-the-original-story-family-work-and-story-relationships-belong-to-the-original-work-and-are-separate-from-the-current-desktop-companion-user'
              ],
          ),
          'condition',
        ),
      );
    }

    const adjacent = (e) => e.source === node.id || e.target === node.id;
    const shown = shownEdges().filter(adjacent);
    const total = graph.edges.filter(adjacent).length;
    const hiddenByFilterCount = Math.max(0, total - shown.length);
    const hiddenBySpoiler = total === 0 && !!node.hiddenRelationCount;
    if (total === 0 && !hiddenBySpoiler) {
      notices.push(
        textLine(
          graphText(
            ($) => $['graph-this-person-s-relationships-have-not-been-organized-this-does-not-imply-there-are-none-in-the-original-work'],
          ),
          'relationship-notice',
        ),
      );
    }
    if (!node.details.length) {
      metaLines.push(
        textLine(
          graphText(
            graph.canon && !graph.canon.spoilers
              ? ($) => $['graph-background-and-original-quotations-are-hidden-by-spoiler-settings']
              : ($) => $['graph-background-information-has-not-been-organized-verified-relationships-are-listed-below'],
          ),
          'source',
        ),
      );
    }

    const sections = ['background', 'trait', 'experience', 'world', 'note']
      .map((kind) => ({
        heading: KIND_NAMES[kind],
        localizedHeading: true,
        claims: node.details
          .filter((item) => item.kind === kind)
          .map((item, index) =>
            buildClaim(
              item,
              {
                title: kind === 'world' || item.userEdited ? item.title : undefined,
                local: item.userEdited,
                source:
                  !item.userEdited && item.characterName
                    ? `${graphText(($) => $['graph-source'])} ${item.characterName} · ${item.version}`
                    : undefined,
              },
              index,
            ),
          ),
      }))
      .filter((section) => section.claims.length);

    const related = shown
      .map((edge) => {
        const targetNode = nodeById(edge.source === node.id ? edge.target : edge.source);
        if (!targetNode) return null;
        const attitude = edge.attitudes?.[node.id] || edge.attitudes?.[targetNode.id] || '';
        return {
          id: targetNode.id,
          name: targetNode.name,
          localizedNames: targetNode.localizedNames,
          userNameOverride: !!targetNode.profileEdit?.fields?.name,
          avatar: avatar(targetNode),
          installed: !!targetNode.installed,
          label: edge.label,
          primaryCategory: primaryCategoryOf(edge, relationFilter),
          snippet: attitude ? (attitude.length > 68 ? `${attitude.slice(0, 68)}…` : attitude) : undefined,
          edge: edge.id,
          choose: () => void selectPerson(targetNode.id, true),
          details: () => {
            showDetails(edge);
            if (!three()) void render(false);
          },
        };
      })
      .filter(Boolean);

    const canon =
      node.canonCount && graph.canon
        ? {
            count: node.canonCount,
            enabled: spoilersEnabled && !!graph.canon.spoilers,
            error: (msg: string) => {
              setStatus(msg);
              notify(msg, true);
            },
            async fetch(offset: number) {
              const generation = detailEpoch;
              const page = await read('canon-page', {
                groupId: graph.groupId,
                revision: graph.revision,
                entityId: node.entityId,
                offset,
              });
              return generation === detailEpoch && selected === node.id ? page : null;
            },
          }
        : undefined;

    const original = node.userEdited
      ? {
          heading: `${node.original.name} · ${node.original.role}`,
          claims: node.original.details.map((item, index) => buildClaim(item, {}, index)),
        }
      : undefined;

    graphStore.inspector.publish({
      type: 'person',
      id: node.id,
      name: node.name,
      localizedNames: node.localizedNames,
      userNameOverride: !!node.profileEdit?.fields?.name,
      avatar: avatar(node),
      role: node.roleUiKey ? localizedGraphRole(node.roleUiKey, graphText) : node.role,
      installed: !!node.installed,
      version: node.version || undefined,
      label: node.installed ? `已安装角色 · ${node.version}` : '资料人物 · 无需安装为桌宠',
      labelKey: node.installed
        ? ($) => $['graph-installed-character']
        : ($) => $['graph-archived-person-installation-as-a-companion-is-not-required'],
      labelValues: { version: node.version || '' },
      userEdited: !!node.userEdited,
      edit: graph.editable ? () => void openProfileEditor(node.id) : undefined,
      addRelation: graph.relationEditable && graph.nodes.length >= 2 ? () => void openRelationEditor(node.id) : undefined,
      hiddenByFilterCount,
      hiddenBySpoiler,
      notices,
      metaLines,
      sections,
      original,
      related,
      canon,
    });
  }

  function showBackgroundDetails(item) {
    detailEdgeId = null;
    detailBackground = item;
    detailEpoch++;
    graphStore.evidence.publish(null);
    graphStore.inspector.publish({ type: 'background', title: item.title, claim: buildClaim(item) });
  }

  function publishDirectory() {
    if (closed) return;
    const q = searchQuery.trim().toLocaleLowerCase();
    const allNodes = graph?.nodes || [];
    const visibleEdges = shownEdges();
    const degree = new Map<string, number>();
    for (const e of visibleEdges) {
      degree.set(e.source, (degree.get(e.source) || 0) + 1);
      degree.set(e.target, (degree.get(e.target) || 0) + 1);
    }
    const matched = allNodes.filter((n) =>
      `${displayName(n)} ${n.name} ${n.role} ${(n.aliases || []).join(' ')}`.toLocaleLowerCase().includes(q),
    );
    graphStore.directory.publish({
      people: matched.map((n) => ({
        id: n.id,
        name: displayName(n),
        role: n.roleUiKey ? localizedGraphRole(n.roleUiKey, graphText) : n.role || '',
        image: avatar(n),
        installed: !!n.installed,
        relationCount: degree.get(n.id) || 0,
      })),
      totalCount: allNodes.length,
      selectedId: selected,
      empty: matched.length
        ? undefined
        : allNodes.length
          ? ($) => $['graph-no-matching-people']
          : ($) => $['graph-no-people-in-this-category'],
    });
  }

  // --- 2D (G6) & 3D (ForceGraph3D) Renderers ---

  function data2() {
    const activeEdge = detailEdgeId ? graph.edges.find((e) => e.id === detailEdgeId) : null;
    const edgeEndpoints = activeEdge ? new Set([activeEdge.source, activeEdge.target]) : null;
    const relatives = selected ? near(selected) : edgeEndpoints;
    const count = graph.nodes.length;
    const radius = count > 30 ? 320 : 200;
    return {
      nodes: graph.nodes.map((n, i) => {
        const active = !relatives || relatives.has(n.id);
        const isPrimary = n.id === selected || !!edgeEndpoints?.has(n.id);
        const angle = (i * Math.PI * 2) / Math.max(count, 1) - Math.PI / 2;
        const p = positions[n.id]?.point || [Math.cos(angle) * radius, Math.sin(angle) * radius * 0.8];
        const nodeSize = isPrimary ? 58 : 50;
        const icon = canvasAvatar(n);
        const iconSize = icon.circular ? nodeSize - 6 : Math.floor(nodeSize * 0.64);
        return {
          id: n.id,
          style: {
            x: p[0],
            y: p[1],
            size: nodeSize,
            fill: palette.nodeFill,
            stroke: color(n),
            lineWidth: isPrimary ? 3 : n.installed ? 2 : 1.5,
            opacity: active ? 1 : 0.16,
            iconSrc: icon.src,
            iconWidth: iconSize,
            iconHeight: iconSize,
            labelText: count > 100 && !active ? '' : displayName(n),
            labelFontFamily: palette.fontFamily,
            labelFontSize: isPrimary ? 14 : 13,
            labelFontWeight: isPrimary ? 600 : 500,
            labelPlacement: 'bottom',
            labelOffsetY: 8,
            labelFill: active ? palette.label : palette.dimLabel,
            labelBackground: active,
            labelBackgroundFill: palette.canvas,
            labelBackgroundOpacity: 0.82,
            labelBackgroundRadius: 4,
            labelPadding: [2, 6],
          },
        };
      }),
      edges: shownEdges().map((e) => {
        const isSelectedEdge = e.id === detailEdgeId;
        const visible = !relatives || (relatives.has(e.source) && relatives.has(e.target));
        const connectedToSelected = isSelectedEdge || (!!selected && (e.source === selected || e.target === selected));
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          style: {
            stroke: edgeColor(e),
            lineWidth: isSelectedEdge ? 3.5 : connectedToSelected ? 2.4 : 1.7,
            increasedLineWidthForHitTesting: 0,
            lineDash: e.uncertain ? [4, 4] : undefined,
            opacity: isSelectedEdge ? 1 : visible ? (connectedToSelected ? 0.95 : 0.78) : 0.12,
            labelText:
              labels && (count <= 60 || (selected && visible) || isSelectedEdge)
                ? e.label.length > 18
                  ? `${e.label.slice(0, 18)}…`
                  : e.label
                : '',
            labelFontFamily: palette.fontFamily,
            labelFontSize: 12,
            labelFill: palette.edgeLabel,
            labelBackground: true,
            labelBackgroundFill: palette.canvas,
            labelBackgroundOpacity: 0.92,
            labelBackgroundRadius: 4,
            labelPadding: [2, 5],
            labelAutoRotate: true,
          },
        };
      }),
    };
  }

  async function draw2(fit: boolean, preserveViewport = false, focusTarget?: { id: string; alwaysCenter: boolean }) {
    const host = getGraph2d();
    if (!host || !vendor.Graph) {
      throw Error(graphText(($) => $['graph-the-2d-graph-could-not-load-use-the-directory-on-the-left-to-read-profiles']));
    }
    if (!g2 || focusTarget) {
      // Wait for React to commit filter strip / inspector drawer / aria-busy layout so host size is exact.
      await nextFrame();
      if (closed) return;
    }
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!g2) {
      g2 = new vendor.Graph({
        container: host,
        width,
        height,
        animation: false,
        padding: [68, 52, 68, 52],
        data: data2(),
        node: { type: 'circle' },
        edge: { type: 'line' },
        behaviors: ['drag-canvas', 'zoom-canvas', 'drag-element'],
      });
      g2.on('node:click', (event) => {
        if (lastPointerMoved) return;
        void selectPerson(event.target.id, false);
      });
      g2.on('node:dblclick', (event) => {
        void openPersonIn3d(event.target.id);
      });
      g2.on('canvas:click', () => {
        if (lastPointerMoved) return;
        if (selected || detailEdgeId || detailBackground) void clearSelection();
      });
      await g2.render();
      const saved = viewports.get(graph.groupId);
      if (!fit && saved) {
        await g2.zoomTo(saved.zoom, false);
        const origin = g2.getViewportByCanvas([0, 0]);
        await g2.translateBy(
          saved.position.map((v, i) => v - origin[i]),
          false,
        );
        if (selected) {
          const [vx, vy] = g2.getViewportByCanvas(g2.getElementPosition(selected));
          if (vx < 48 || vx > width - 48 || vy < 48 || vy > height - 48) {
            await g2.focusElement(selected, false);
          }
        }
      } else {
        await g2.fitView();
      }
      viewports.set(graph.groupId, { zoom: g2.getZoom(), position: g2.getViewportByCanvas([0, 0]).slice(0, 2) });
    } else {
      const [curW, curH] = g2.getSize();
      if (width > 0 && height > 0 && (width !== curW || height !== curH)) {
        g2.setSize(width, height);
      }
      g2.setData(data2());
      await g2.render();
      const saved = viewports.get(graph.groupId);
      if (fit) {
        await g2.fitView();
        viewports.set(graph.groupId, { zoom: g2.getZoom(), position: g2.getViewportByCanvas([0, 0]).slice(0, 2) });
      } else if (focusTarget) {
        try {
          const animate = !reducedMotion();
          if (focusTarget.alwaysCenter) {
            const currentZoom = g2.getZoom();
            if (currentZoom < 0.55 || currentZoom > 1.35) {
              await g2.zoomTo(Math.max(0.75, Math.min(1.05, currentZoom)), false);
            }
            await g2.focusElement(focusTarget.id, animate);
          } else {
            const [vx, vy] = g2.getViewportByCanvas(g2.getElementPosition(focusTarget.id));
            const marginX = Math.min(84, width * 0.2);
            const marginY = Math.min(84, height * 0.2);
            if (vx < marginX || vx > width - marginX || vy < marginY || vy > height - marginY) {
              await g2.focusElement(focusTarget.id, animate);
            }
          }
          viewports.set(graph.groupId, { zoom: g2.getZoom(), position: g2.getViewportByCanvas([0, 0]).slice(0, 2) });
        } catch {
          // Ignore focus errors if element is not mounted.
        }
      } else if (saved && preserveViewport) {
        await g2.zoomTo(saved.zoom, false);
        const origin = g2.getViewportByCanvas([0, 0]);
        await g2.translateBy(
          saved.position.map((v, i) => v - origin[i]),
          false,
        );
      }
    }
    if (!g2.__viewHooks) {
      g2.__viewHooks = true;
      g2.on('node:dragend', (event) => {
        const id = event.target.id;
        const p = g2.getElementPosition(id);
        positions[id] = { point: [p[0], p[1]], fixed: true };
        viewChanged();
      });
      g2.on('aftertransform', () => {
        clearHover();
        viewChanged();
      });
    }
    state.renderers.two = true;
  }

  function sprite(n) {
    const { THREE } = vendor;
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 230;
    const x = c.getContext('2d');
    const name = displayName(n);
    x.textAlign = 'center';
    x.fillStyle = palette.nodeFill;
    x.beginPath();
    x.arc(200, 70, 40, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = color(n);
    x.lineWidth = n.id === selected ? 4.5 : 3;
    x.stroke();
    x.fillStyle = color(n);
    x.font = `600 30px ${palette.fontFamily}`;
    x.fillText(name[0] || '?', 200, 81);
    x.fillStyle = palette.label;
    x.font = `600 ${n.background ? '24' : '30'}px ${palette.fontFamily}`;
    const title = name.length > 13 ? `${name.slice(0, 12)}…` : name;
    x.fillText(title, 200, 145);
    x.fillStyle = palette.secondaryLabel;
    x.font = `400 20px ${palette.fontFamily}`;
    x.fillText(
      graphText(
        n.background
          ? ($) => $['graph-background-information']
          : n.installed
            ? ($) => $['graph-role-installed']
            : ($) => $['graph-archived-person'],
      ),
      200,
      180,
    );
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, sizeAttenuation: false });
    const value = new THREE.Sprite(material);
    value.scale.set(0.28, 0.161, 1);
    sprites.set(n.id, value);
    textures.add(texture);
    texture.addEventListener('dispose', () => textures.delete(texture));
    material.addEventListener('dispose', () => {
      if (sprites.get(n.id) === value) sprites.delete(n.id);
    });
    if (n.avatar) {
      const image = new Image();
      image.onload = () => {
        if (closed || sprites.get(n.id) !== value) return;
        x.save();
        x.beginPath();
        x.arc(200, 70, 38, 0, Math.PI * 2);
        x.clip();
        x.drawImage(image, 162, 32, 76, 76);
        x.restore();
        texture.needsUpdate = true;
      };
      image.src = n.avatar;
    }
    return value;
  }

  function data3() {
    const ids = near(selected!);
    const people = graph.nodes.filter((n) => ids.has(n.id));
    const center = nodeById(selected);
    const ns = people.map((n) => ({ ...n, x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0 }));
    const extras = ['background', 'experience', 'world', 'trait', 'note']
      .map((kind) => center.details.find((d) => d.kind === kind))
      .filter(Boolean);
    for (const d of extras) {
      ns.push({
        id: `background:${d.id}`,
        name: d.kind === 'world' ? d.title : d.text.slice(0, 14) + (d.text.length > 14 ? '…' : ''),
        detail: d,
        background: true,
        x: 0,
        y: 0,
        z: 0,
        fx: 0,
        fy: 0,
        fz: 0,
      });
    }
    const surrounding = ns.filter((n) => n.id !== selected);
    surrounding.forEach((n, i) => {
      const angle = -Math.PI / 2 + (i * Math.PI * 2) / Math.max(surrounding.length, 1);
      n.x = n.fx = Math.cos(angle) * 245;
      n.y = n.fy = Math.sin(angle) * 190;
      n.z = n.fz = ((i % 3) - 1) * 45;
    });
    for (const n of ns) {
      const p = spatialView?.positions[n.id];
      if (p) [n.x, n.y, n.z, n.fx, n.fy, n.fz] = [...p, ...p];
    }
    return {
      nodes: ns,
      links: [
        ...shownEdges()
          .filter((e) => ids.has(e.source) && ids.has(e.target))
          .map((e) => ({ ...e })),
        ...extras.map((d) => ({ id: `background-edge:${d.id}`, source: selected, target: `background:${d.id}`, label: d.title, background: true })),
      ],
    };
  }

  function focus3d() {
    const n = g3?.graphData().nodes.find((node) => node.id === selected);
    if (n) g3.cameraPosition({ x: 25, y: 15, z: 680 }, n, reducedMotion() ? 0 : 420);
  }

  function draw3() {
    if (unavailable3d) throw Error(graphText(($) => $['graph-3d-unavailable']));
    const host = getGraph3d();
    if (!host) return;
    if (!g3) {
      const canvas = document.createElement('canvas');
      if (!canvas.getContext('webgl2')) {
        throw Error(graphText(($) => $['graph-the-graphics-environment-does-not-support-3d-switched-to-2d-view']));
      }
      if (!vendor.ForceGraph3D || !vendor.THREE) {
        throw Error(graphText(($) => $['graph-the-3d-component-could-not-load-switched-to-2d-view']));
      }
      g3 = vendor
        .ForceGraph3D({ controlType: 'orbit', rendererConfig: { antialias: true } })(host)
        .showNavInfo(false)
        .enableNodeDrag(false)
        .nodeId('id')
        .nodeLabel((n) => graphLabel(displayName(n)))
        .nodeThreeObject(sprite)
        .nodeThreeObjectExtend(false)
        .cooldownTicks(0)
        .linkLabel((e) => (e.background ? graphLabel(e.label) : ''))
        .linkColor((e) => (e.background ? palette.background : edgeColor(e)))
        .linkOpacity(0.84)
        .linkWidth(1.5)
        .linkHoverPrecision(4)
        .linkCurvature((e) => (e.background || e.source.id === selected || e.target.id === selected ? 0 : 0.18))
        .onNodeClick((n) => {
          if (n.background) {
            showBackgroundDetails(n.detail);
            return;
          }
          void selectPerson(n.id, false);
        });
      g3.controls().enableDamping = false;
      g3.controls().addEventListener('change', clearHover);
      g3.controls().addEventListener('end', viewChanged);
      g3.renderer().domElement.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        release3();
        unavailable3d = true;
        flat = true;
        setStatus(graphText(($) => $['graph-the-3d-context-was-lost-returned-to-2d-view']));
        void render(false);
      });
    }
    g3.backgroundColor(palette.canvas).width(host.clientWidth).height(host.clientHeight).graphData(data3());
    g3.resumeAnimation();
    if (restoreCamera) {
      g3.cameraPosition(
        restoreCamera,
        spatialView ? { x: spatialView.target[0], y: spatialView.target[1], z: spatialView.target[2] } : { x: 0, y: 0, z: 0 },
        0,
      );
      restoreCamera = null;
    } else {
      focus3d();
    }
    state.renderers.three = true;
  }

  function render(fit = false, appearanceChanged = false, focusTarget?: { id: string; alwaysCenter: boolean }) {
    const revision = ++renderEpoch;
    state.ready = false;
    queue = queue
      .catch(() => {})
      .then(async () => {
        if (closed || revision !== renderEpoch || !graph) return;
        state.error = null;
        engineError = null;
        clearHover();
        const nextPalette = readPalette();
        if (appearanceChanged) {
          clearAvatarCache();
          captureView();
          if (g3 && three()) restoreCamera = g3.cameraPosition();
        }
        palette = nextPalette;
        const spatial = three();
        const host2d = getGraph2d();
        const host3d = getGraph3d();
        if (host2d) host2d.hidden = spatial;
        if (host3d) host3d.hidden = !spatial;
        if (!spatial && g3) g3.pauseAnimation();
        publishWorkbench();
        try {
          if (spatial) draw3();
          else await draw2(fit, appearanceChanged, focusTarget);
          if (closed || revision !== renderEpoch) return;
          state.view = spatial ? 'focused-3d' : selected ? 'focused-2d' : 'overview';
          state.ready = true;
          statusText = graph.warnings.length ? graph.warnings.map(graphNotice).join('；') : graphNotice(graph.coverage);
          publishWorkbench();
          resizeStage();
        } catch (error) {
          if (closed || revision !== renderEpoch) return;
          const message = (error as Error).message;
          state.error = message;
          if (spatial) {
            unavailable3d = true;
            flat = true;
            release3();
            if (host3d) host3d.hidden = true;
            if (host2d) host2d.hidden = false;
            try {
              await draw2(false);
              state.ready = true;
              state.view = 'focused-2d';
            } catch {
              // Keep engineError visible below.
            }
            if (closed || revision !== renderEpoch) return;
          }
          statusText = message;
          engineError = graphText(($) => $['graph-the-character-list-and-text-details-remain-available'], { error: message });
          publishWorkbench();
        }
        publishDirectory();
        if (appearanceChanged) {
          if (detailBackground) showBackgroundDetails(detailBackground);
          else showDetails(detailEdgeId ? graph.edges.find((e) => e.id === detailEdgeId) : undefined);
        }
      });
    return queue;
  }

  function release3(clear = true) {
    if (clear) clearHover();
    if (g3) {
      const old = g3;
      g3 = null;
      old._destructor();
    }
    [...textures].forEach((t) => t.dispose());
    textures.clear();
    sprites.forEach((s) => s.material.dispose());
    sprites.clear();
    state.renderers.three = false;
  }

  function releaseGraphics(clear = true) {
    release3(clear);
    if (g2) {
      g2.destroy();
      g2 = null;
    }
    state.renderers = { two: false, three: false };
  }

  // --- Navigation & Public UI Actions ---

  async function selectPerson(id: string, shouldFocusCanvas = true) {
    if (closed || !nodeById(id) || !(await mayLeave())) return;
    captureView();
    selected = id;
    hiddenSelection = null;
    spatialView = null;
    showDetails();
    await render(false, false, !three() ? { id, alwaysCenter: shouldFocusCanvas } : undefined);
    viewChanged();
  }

  async function openPersonIn3d(id: string) {
    if (closed || !nodeById(id) || !(await mayLeave())) return;
    captureView();
    selected = id;
    hiddenSelection = null;
    spatialView = null;
    if (!unavailable3d) flat = false;
    showDetails();
    await render(false);
    viewChanged();
  }

  function selectRelation(edgeId: string) {
    const edge = graph?.edges.find((e) => e.id === edgeId);
    if (edge) {
      showDetails(edge);
      if (!three()) void render(false);
    }
  }

  async function clearSelection() {
    if (closed || !(await mayLeave())) return;
    captureView();
    selected = null;
    detailEdgeId = null;
    detailBackground = null;
    hiddenSelection = null;
    flat = true;
    showDetails();
    await render(false);
    viewChanged();
  }

  async function setViewMode(mode: '2d' | '3d') {
    if (!graph || closed) return;
    if (mode === '3d') {
      if (unavailable3d) {
        notify(graphText(($) => $['graph-3d-unavailable']), true);
        return;
      }
      if (!selected) {
        const starter = graph.nodes.find((n) => n.installed) || graph.nodes[0];
        if (!starter) return;
        await openPersonIn3d(starter.id);
        return;
      }
      captureView();
      flat = false;
      await render(false);
      viewChanged();
      return;
    }
    captureView();
    flat = true;
    await render(false);
    viewChanged();
  }

  async function setGroup(groupId: string) {
    if (!groupId || groupId === currentGroupId) return;
    if (!(await mayLeave())) return;
    currentGroupId = groupId;
    publishWorkbench();
    await load(groupId);
  }

  function setSearch(query: string) {
    searchQuery = query;
    publishWorkbench();
    publishDirectory();
  }

  async function setSpoilers(enabled: boolean) {
    if (enabled === spoilersEnabled) return;
    if (!(await mayLeave())) return;
    spoilersEnabled = enabled;
    publishWorkbench();
    if (graph) await load(graph.groupId, true);
  }

  async function setRelationFilter(next: GraphRelationFilter) {
    if (next === relationFilter) return;
    if (!(await mayLeave())) return;
    captureView();
    relationFilter = next;
    restoreCamera = g3 ? g3.cameraPosition() : null;
    showDetails(detailEdgeId ? graph?.edges.find((e) => e.id === detailEdgeId) : undefined);
    await render(false);
  }

  function setEdgeLabels(enabled: boolean) {
    labels = enabled;
    publishWorkbench();
    void render(false);
  }

  function zoomIn() {
    if (three() && g3) {
      const c = g3.cameraPosition();
      const t = g3.controls().target;
      const factor = 0.78;
      g3.cameraPosition(
        { x: t.x + (c.x - t.x) * factor, y: t.y + (c.y - t.y) * factor, z: t.z + (c.z - t.z) * factor },
        t,
        reducedMotion() ? 0 : 180,
      );
      return;
    }
    if (g2) void g2.zoomBy(1.26, !reducedMotion());
  }

  function zoomOut() {
    if (three() && g3) {
      const c = g3.cameraPosition();
      const t = g3.controls().target;
      const factor = 1.28;
      g3.cameraPosition(
        { x: t.x + (c.x - t.x) * factor, y: t.y + (c.y - t.y) * factor, z: t.z + (c.z - t.z) * factor },
        t,
        reducedMotion() ? 0 : 180,
      );
      return;
    }
    if (g2) void g2.zoomBy(0.79, !reducedMotion());
  }

  function resetCamera() {
    if (three() && g3) focus3d();
    else if (g2) {
      void g2.fitView(undefined, !reducedMotion()).then(() => {
        if (!closed && g2 && graph) {
          viewports.set(graph.groupId, { zoom: g2.getZoom(), position: g2.getViewportByCanvas([0, 0]).slice(0, 2) });
        }
      });
    }
  }

  async function relayout() {
    if (!graph) return;
    await arrange(true);
    await render(true);
    viewChanged();
  }

  async function resetView() {
    if (!graph || !(await mayLeave())) return;
    const groupId = graph.groupId;
    const answer = await question(
      graphText(($) => $['graph-reset-category-view']),
      graphText(($) => $['graph-clear-this-category-s-node-positions-and-camera-view-person-edits-are-retained']),
    );
    if (answer === 'cancel') return;
    const result = await api.write({ session, action: 'view-reset', groupId });
    if (result?.error) {
      setStatus(result.error);
      notify(result.error, true);
      return;
    }
    savedView = null;
    viewDirty = false;
    viewSaveError = null;
    clearTimeout(viewTimer);
    releaseGraphics();
    positions = {};
    spatialView = null;
    selected = null;
    detailEdgeId = null;
    detailBackground = null;
    hiddenSelection = null;
    flat = true;
    viewports.delete(groupId);
    await arrange(true);
    showDetails();
    await render(true);
    viewChanged();
  }

  function retrySaveView() {
    viewDirty = true;
    flushView()
      .then(() => {
        viewSaveError = null;
        const msg = graphText(($) => $['graph-view-saved']);
        setStatus(msg);
        notify(msg);
      })
      .catch((error) => {
        const msg = `${graphText(($) => $['graph-save-failed'])} ${(error as Error).message}`;
        viewSaveError = msg;
        setStatus(msg);
        notify(msg, true);
      });
  }

  // --- Data Loading ---

  async function load(groupId: string, preserve = false, checkOnly = false) {
    const priorGraph = graph;
    const requestedGroup = groupId;
    const requestedSpoilers = spoilersEnabled;
    if (!checkOnly) state.ready = false;
    cancelLayout();
    if (graph) {
      try {
        await flushView();
      } catch (error) {
        if (graph === priorGraph) {
          if (currentGroupId === requestedGroup) currentGroupId = graph.groupId;
          if (spoilersEnabled === requestedSpoilers && typeof graph.canon?.spoilers === 'boolean') {
            spoilersEnabled = graph.canon.spoilers;
          }
        }
        state.ready = true;
        const msg = `${graphText(($) => $['graph-could-not-save-view'])} ${(error as Error).message}`;
        viewSaveError = msg;
        setStatus(msg);
        notify(msg, true);
        return;
      }
    }

    const generation = ++epoch;
    const previous =
      preserve && graph?.groupId === groupId
        ? { selected, flat, unavailable3d, camera: g3 && three() ? g3.cameraPosition() : null }
        : null;
    if (!checkOnly) {
      detailEpoch++;
      state.ready = false;
      state.error = null;
      engineError = null;
      graphStore.evidence.publish(null);
      busy = true;
      statusText = '';
      publishWorkbench();
    }
    if (previous && !selected && g2) {
      viewports.set(groupId, { zoom: g2.getZoom(), position: g2.getViewportByCanvas([0, 0]).slice(0, 2) });
    }

    try {
      const result = await read('group', { groupId, spoilers: spoilersEnabled });
      if (closed || generation !== epoch) return;
      if (checkOnly && graph?.revision === result.revision) return;
      ++renderEpoch;
      detailEpoch++;
      await queue.catch(() => {});
      if (closed || generation !== epoch) return;
      releaseGraphics();
      graph = result;
      currentGroupId = groupId;
      savedView = await read('view', { groupId });
      if (closed || generation !== epoch) return;
      positions = structuredClone(savedView?.positions || {});
      const valid = new Set(graph.nodes.map((n) => n.id));
      if (spoilersEnabled) {
        for (const id of Object.keys(positions)) {
          if (
            !valid.has(id) &&
            !['entity:example-work:example-work.shishido', 'entity:example-work:example-work.speaker-31e267066ca9'].includes(id)
          ) {
            delete positions[id];
          }
        }
      }
      if (savedView?.viewport) viewports.set(groupId, savedView.viewport);
      spatialView = savedView?.spatial || null;
      selected =
        previous && nodeById(previous.selected)
          ? previous.selected
          : nodeById(savedView?.selected)
            ? savedView.selected
            : null;
      hiddenSelection = !selected && savedView?.selected && !spoilersEnabled ? savedView.selected : null;
      // Only enter 3D automatically if the previous state or saved view explicitly opted into 3D with a spatial view.
      flat = previous?.flat ?? (savedView ? savedView.flat ?? true : true);
      unavailable3d = previous?.unavailable3d || false;
      restoreCamera = selected
        ? previous?.camera ||
          (spatialView ? { x: spatialView.camera[0], y: spatialView.camera[1], z: spatialView.camera[2] } : null)
        : null;
      // Reset active category filter if the new group doesn't have any edges in that category.
      if (relationFilter !== 'all' && !graph.edges.some((e) => (e.categories || ['other']).includes(relationFilter))) {
        relationFilter = 'all';
      }
      publishWorkbench();
      publishDirectory();
      showDetails();
      await arrange();
      if (generation !== epoch || closed) return;
      restoringView = true;
      try {
        await render(!previous && !savedView?.viewport);
      } finally {
        restoringView = false;
      }
      viewChanged();
    } catch (error) {
      if (generation === epoch && !closed) {
        ++renderEpoch;
        await queue.catch(() => {});
        if (closed || generation !== epoch) return;
        releaseGraphics();
        graph = null;
        const message = (error as Error).message;
        state.error = message;
        statusText = message;
        graphStore.directory.publish({ people: [], totalCount: 0, selectedId: null });
        graphStore.inspector.publish({ type: 'error', message });
        publishWorkbench();
      }
    } finally {
      if (generation === epoch && !closed && !checkOnly) {
        busy = false;
        publishWorkbench();
      }
    }
  }

  async function initialize(checkOnly = false, destination?) {
    if (refreshing || (draft && checkOnly)) return;
    if (!checkOnly && !(await mayLeave())) return;
    refreshing = true;
    try {
      const result = await read('initialize');
      if (closed) return;
      groups = result.groups.map((g) => ({ id: g.id, name: g.name }));
      if (!groups.some((g) => g.id === currentGroupId)) {
        currentGroupId = groups[0]?.id || '';
      }
      if (destination?.groupId && groups.some((g) => g.id === destination.groupId)) {
        currentGroupId = destination.groupId;
      }
      publishWorkbench();
      if (currentGroupId) {
        await load(currentGroupId, true, checkOnly);
      } else {
        setStatus(graphText(($) => $['graph-no-work-categories-yet']));
      }
      if (destination?.nodeId && graph?.nodes.some((n) => n.id === destination.nodeId) && selected !== destination.nodeId) {
        await selectPerson(destination.nodeId, true);
      }
    } catch (error) {
      if (!closed) {
        state.error = (error as Error).message;
        setStatus((error as Error).message);
      }
    } finally {
      refreshing = false;
      if (!closed && !checkOnly) {
        busy = false;
        publishWorkbench();
      }
    }
  }

  // --- Observers & Lifecycle ---

  const refocus = () => {
    if (session && graph && state.ready && !closed && !saving) void initialize(true);
  };
  window.addEventListener('focus', refocus);
  window.addEventListener('blur', clearHover);

  function resizeStage() {
    if (closed || !graph) return;
    if (three()) {
      const host = getGraph3d();
      if (g3 && host && host.clientWidth > 0 && host.clientHeight > 0) {
        g3.width(host.clientWidth).height(host.clientHeight);
      }
      return;
    }
    const host = getGraph2d();
    if (g2 && host && host.clientWidth > 0 && host.clientHeight > 0) {
      const width = host.clientWidth;
      const height = host.clientHeight;
      const [curW, curH] = g2.getSize();
      if (width === curW && height === curH) return;
      g2.setSize(width, height);
      viewports.set(graph.groupId, { zoom: g2.getZoom(), position: g2.getViewportByCanvas([0, 0]).slice(0, 2) });
    }
  }

  const stageEl = getStage();
  const resizeObserver = new ResizeObserver(() => {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      resizeStage();
    });
  });
  if (stageEl) resizeObserver.observe(stageEl);

  const onVisibility = () => {
    if (g3) {
      if (document.hidden || !three()) g3.pauseAnimation();
      else g3.resumeAnimation();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  const appearanceObserver = new MutationObserver(() => {
    if (graph) void render(false, true);
  });
  appearanceObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-platform-appearance', 'style'],
  });

  const onLanguageChange = () => {
    publishWorkbench();
    if (graph) {
      publishDirectory();
      if (!draft && !graphStore.evidence.read()) {
        if (detailBackground) showBackgroundDetails(detailBackground);
        else showDetails(detailEdgeId ? graph.edges.find((edge) => edge.id === detailEdgeId) : undefined);
      }
      publishActiveEditor();
      if (state.ready) void render(false, true);
    }
  };
  window.desketI18n?.on('languageChanged', onLanguageChange);

  async function dispose() {
    if (closed) return;
    closed = true;
    const resolve = choiceResolve;
    choiceResolve = null;
    resolve?.('cancel');
    cancelLayout();
    clearTimeout(viewTimer);
    clearTimeout(avatarRefreshTimer);
    cancelAnimationFrame(resizeFrame);
    resizeFrame = 0;
    epoch++;
    detailEpoch++;
    renderEpoch++;
    resizeObserver.disconnect();
    appearanceObserver.disconnect();
    window.desketI18n?.off('languageChanged', onLanguageChange);
    window.removeEventListener('focus', refocus);
    window.removeEventListener('blur', clearHover);
    document.removeEventListener('visibilitychange', onVisibility);
    for (const fn of hostCleanup) fn();
    cancelAnimationFrame(hoverFrame);
    graphStore.reset();
    await queue.catch(() => {});
    releaseGraphics(false);
    clearAvatarCache();
    state.disposed = true;
    state.ready = false;
    graph = null;
  }

  void initialize(false, target);

  return Object.freeze({
    dispose,
    flushView,
    leave,
    reload: () => void initialize(false),
    setGroup: (id: string) => void setGroup(id),
    setSearch,
    setSpoilers: (enabled: boolean) => void setSpoilers(enabled),
    setRelationFilter: (filter: GraphRelationFilter) => void setRelationFilter(filter),
    setViewMode: (mode: '2d' | '3d') => void setViewMode(mode),
    setEdgeLabels,
    selectPerson: (id: string, focusCanvas = true) => void selectPerson(id, focusCanvas),
    selectRelation,
    clearSelection: () => void clearSelection(),
    closeEvidence,
    zoomIn,
    zoomOut,
    resetCamera,
    relayout: () => void relayout(),
    cancelLayout,
    resetView: () => void resetView(),
    retrySaveView,
    openProfileEditor: (nodeId?: string) => void openProfileEditor(nodeId),
    openRelationEditor: (a?: string, b?: string) => void openRelationEditor(a, b),
    changeRelationPair: (a: string, b: string) => void changeRelationPair(a, b),
    swapRelationPair: () => void swapRelationPair(),
    saveDraft: () => void saveDraft(),
    cancelDraft: () => void mayLeave(),
    restoreDraftOriginal: () => void restoreDraftOriginal(),
    openReviewDialog,
    closeReviewDialog,
    resolveChoice,
    inspection: () => ({
      ...state,
      hoveredEdge: hoverEdge?.id || null,
      layoutRunning: !!layoutWorker,
      viewDirty,
      viewPositions: positions,
      canon: graph?.canon,
      editing: !!draft,
      editingRelation: draft?.type === 'relation',
      dirty: draftDirty(),
      profileReview: graph?.profileReview.length,
      selected,
      relationFilter,
      visibleEdges: shownEdges().map((e) => ({ id: e.id, source: e.source, target: e.target, categories: e.categories })),
      groupId: graph?.groupId,
      revision: graph?.revision,
      declarationCount: graph?.declarationCount,
      nodes: graph?.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        entityId: n.entityId,
        installed: n.installed,
        aliases: n.aliases,
        userEdited: !!n.userEdited,
        detailCount: n.details.length,
      })),
      edges: graph?.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        uncertain: e.uncertain,
        claims: e.claims?.length,
        label: e.label,
        categories: e.categories,
        attitudes: e.attitudes,
        userEdited: e.userEdited,
        localOnly: e.localOnly,
      })),
      visible: three() && g3 ? g3.graphData().nodes.map((n) => n.id) : graph?.nodes.map((n) => n.id),
      camera: g3 ? g3.cameraPosition() : null,
      spatialPositions:
        g3 && three()
          ? g3.graphData().nodes.map((n) => ({ id: n.id, background: !!n.background, ...g3.graph2ScreenCoords(n.x, n.y, n.z) }))
          : null,
      viewport: g2 ? { zoom: g2.getZoom(), position: g2.getViewportByCanvas([0, 0]).slice(0, 2) } : null,
      positions:
        g2 && !three() ? graph?.nodes.map((n) => ({ id: n.id, point: g2.getViewportByCanvas(g2.getElementPosition(n.id)) })) : null,
    }),
  });
}

export type GraphController = ReturnType<typeof createGraphController>;
