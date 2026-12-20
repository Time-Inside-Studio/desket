import type { GraphSelector } from '../shared/graph-text';
import { createWindowView } from '../shared/window-view';

export type GraphCategoryKey = 'family' | 'work' | 'story' | 'social' | 'local' | 'other';
export type GraphRelationFilter = 'all' | GraphCategoryKey;

export const GRAPH_CATEGORIES: ReadonlyArray<{
  key: GraphCategoryKey;
  dotClass: string;
  label: GraphSelector;
  shortLabel: GraphSelector;
}> = [
  {
    key: 'family',
    dotClass: 'graph-cat-family',
    label: ($) => $['graph-family'],
    shortLabel: ($) => $['graph-family'],
  },
  { key: 'work', dotClass: 'graph-cat-work', label: ($) => $['graph-work'], shortLabel: ($) => $['graph-work'] },
  { key: 'story', dotClass: 'graph-cat-story', label: ($) => $['graph-story'], shortLabel: ($) => $['graph-story'] },
  {
    key: 'social',
    dotClass: 'graph-cat-social',
    label: ($) => $['graph-hometown-old-acquaintances'],
    shortLabel: ($) => $['graph-old-acquaintances'],
  },
  {
    key: 'local',
    dotClass: 'graph-cat-local',
    label: ($) => $['graph-local-edits'],
    shortLabel: ($) => $['graph-local-edits'],
  },
  { key: 'other', dotClass: 'graph-cat-other', label: ($) => $['graph-other'], shortLabel: ($) => $['graph-other'] },
];

export type GraphWorkbenchState = {
  busy: boolean;
  ready: boolean;
  groups: Array<{ id: string; name: string }>;
  groupId: string;
  groupName: string;
  search: string;
  spoilers: boolean;
  relationFilter: GraphRelationFilter;
  availableCategories: Array<{ key: GraphCategoryKey; count: number }>;
  viewMode: '2d' | '3d';
  canUse3d: boolean;
  edgeLabels: boolean;
  layoutRunning: boolean;
  selectedId: string | null;
  selectedName: string | null;
  selectedEdgeId: string | null;
  selectedEdgeTitle: string | null;
  nodeCount: number;
  edgeCount: number;
  reviewCount: number;
  relationEditable: boolean;
  coverage: string;
  statusText: string;
  engineError: string | null;
  viewSaveError: string | null;
};

export type GraphPersonRow = {
  id: string;
  name: string;
  role: string;
  image: string;
  installed: boolean;
  relationCount: number;
};

export type GraphDirectoryState = {
  people: GraphPersonRow[];
  totalCount: number;
  selectedId: string | null;
  empty?: GraphSelector;
};

export type GraphHighlightState = {
  width: number;
  height: number;
  path: string;
  stroke: string;
} | null;

export type GraphTooltipState = {
  title: string;
  label: string;
  category: string;
  primaryCategory: GraphCategoryKey;
  lines: string[];
  note?: string;
  edited?: boolean;
  pointerX: number;
  pointerY: number;
  stageWidth: number;
  stageHeight: number;
} | null;

export type GraphSourceRef = {
  id: string;
  label: string;
  show: () => void;
};

export type GraphTextLine = {
  text: string;
  className?: string;
};

export type GraphClaim = {
  id: string | number;
  title?: string;
  text: string;
  context?: GraphTextLine[];
  sources: GraphSourceRef[];
  original?: GraphClaim;
};

export type GraphSection = {
  heading: string | GraphSelector;
  localizedHeading?: boolean;
  claims: GraphClaim[];
};

export type GraphRelationSummary = {
  title: string;
  label: string;
  category: string;
  primaryCategory: GraphCategoryKey;
  lines: string[];
  note?: string;
  edited?: boolean;
};

export type GraphRelatedItem = {
  id: string;
  name: string;
  localizedNames?: Record<string, string>;
  userNameOverride?: boolean;
  avatar: string;
  installed: boolean;
  label: string;
  primaryCategory: GraphCategoryKey;
  snippet?: string;
  edge: string;
  choose: () => void;
  details: () => void;
};

export type GraphCitation = {
  id: string;
  actor: string;
  text: string;
  ja?: string;
  csvRows: number[];
  conditionStatus: string;
  locations: unknown[];
};

export type GraphCanon = {
  count: number;
  enabled: boolean;
  fetch: (offset: number) => Promise<{ items: GraphCitation[]; next: number | null } | null>;
  error: (message: string) => void;
};

export type GraphPersonBrief = {
  id: string;
  name: string;
  avatar: string;
  installed: boolean;
  show: () => void;
};

export type GraphAttitudeEntry = {
  fromId: string;
  fromName: string;
  toName: string;
  text: string;
};

export type GraphInspectorState =
  | null
  | { type: 'error'; message: string }
  | { type: 'background'; title: string; claim: GraphClaim }
  | {
      type: 'relation';
      edgeId: string;
      summary: GraphRelationSummary;
      personA: GraphPersonBrief;
      personB: GraphPersonBrief;
      backPerson?: { id: string; name: string; show: () => void };
      attitudes: GraphAttitudeEntry[];
      hidden: boolean;
      edit?: () => void;
      sections: GraphSection[];
    }
  | {
      type: 'person';
      id: string;
      name: string;
      localizedNames?: Record<string, string>;
      userNameOverride?: boolean;
      avatar: string;
      role: string;
      installed: boolean;
      version?: string;
      label: string;
      labelKey?: GraphSelector;
      labelValues?: Record<string, string>;
      userEdited: boolean;
      edit?: () => void;
      addRelation?: () => void;
      hiddenByFilterCount: number;
      hiddenBySpoiler: boolean;
      notices: GraphTextLine[];
      metaLines: GraphTextLine[];
      sections: GraphSection[];
      original?: { heading: string; claims: GraphClaim[] };
      related: GraphRelatedItem[];
      canon?: GraphCanon;
    };

export type GraphEvidenceState = {
  loading: boolean;
  title?: string;
  actor?: string;
  text?: string;
  ja?: string;
  locations?: unknown[];
  error?: string;
} | null;

export type GraphNameData = {
  name: string;
  localizedNames?: Record<string, string>;
  userNameOverride?: boolean;
};

export type GraphEditorField = {
  id: string;
  label: GraphSelector;
  labelKey?: GraphSelector;
  labelValues?: Record<string, string>;
  labelNames?: Record<string, GraphNameData>;
  value: string;
  max: number;
  change: (value: string) => void;
  multiline?: boolean;
  required?: boolean;
  direction?: string;
};

export type GraphEditorCheck = {
  value: boolean;
  change: (checked: boolean) => void;
};

export type GraphEditorAddition = {
  id: string;
  kind: string;
  change: (kind: string) => void;
  fields: GraphEditorField[];
  remove: () => void;
};

export type GraphEditorOriginal = {
  id: string;
  heading: string;
  text: string;
  source: string;
  conditions: string[];
  hidden: GraphEditorCheck;
  field: GraphEditorField;
};

export type GraphProfileEditorState = {
  title: string;
  version: number;
  dirty: boolean;
  saving: boolean;
  canRestore: boolean;
  error: string | null;
  fields: GraphEditorField[];
  additions: GraphEditorAddition[];
  kinds: Record<string, GraphSelector>;
  add: () => void;
  focus?: string;
  originals: GraphEditorOriginal[];
  stale: number;
} | null;

export type GraphPickerPerson = {
  id: string;
  name: string;
  avatar: string;
  installed: boolean;
};

export type GraphRelationEditorState = {
  version: number;
  dirty: boolean;
  saving: boolean;
  canRestore: boolean;
  canSave: boolean;
  error: string | null;
  people: GraphPickerPerson[];
  personA: string;
  personB: string;
  fields: GraphEditorField[];
  spoiler: GraphEditorCheck & { disabled: boolean };
} | null;

export type GraphReviewRow = {
  id: number;
  heading: string;
  reason: string;
  json: string;
  button: GraphSelector;
  remove: () => void;
};

export type GraphReviewState = {
  open: boolean;
  rows: GraphReviewRow[];
};

export type GraphChoiceState = {
  title: string;
  text: string;
  showSave: boolean;
  discardLabel: GraphSelector;
  cancelLabel: GraphSelector;
} | null;

export const INITIAL_WORKBENCH: GraphWorkbenchState = {
  busy: true,
  ready: false,
  groups: [],
  groupId: '',
  groupName: '',
  search: '',
  spoilers: false,
  relationFilter: 'all',
  availableCategories: [],
  viewMode: '2d',
  canUse3d: true,
  edgeLabels: false,
  layoutRunning: false,
  selectedId: null,
  selectedName: null,
  selectedEdgeId: null,
  selectedEdgeTitle: null,
  nodeCount: 0,
  edgeCount: 0,
  reviewCount: 0,
  relationEditable: false,
  coverage: '',
  statusText: '',
  engineError: null,
  viewSaveError: null,
};

const workbench = createWindowView<GraphWorkbenchState>(INITIAL_WORKBENCH);
const directory = createWindowView<GraphDirectoryState>({ people: [], totalCount: 0, selectedId: null });
const highlight = createWindowView<GraphHighlightState>(null);
const tooltip = createWindowView<GraphTooltipState>(null);
const inspector = createWindowView<GraphInspectorState>(null);
const evidence = createWindowView<GraphEvidenceState>(null);
const profileEditor = createWindowView<GraphProfileEditorState>(null);
const relationEditor = createWindowView<GraphRelationEditorState>(null);
const reviewModal = createWindowView<GraphReviewState>({ open: false, rows: [] });
const choiceModal = createWindowView<GraphChoiceState>(null);

export const graphStore = {
  workbench,
  directory,
  highlight,
  tooltip,
  inspector,
  evidence,
  profileEditor,
  relationEditor,
  reviewModal,
  choiceModal,
  reset() {
    workbench.publish(INITIAL_WORKBENCH);
    directory.publish({ people: [], totalCount: 0, selectedId: null });
    highlight.publish(null);
    tooltip.publish(null);
    inspector.publish(null);
    evidence.publish(null);
    profileEditor.publish(null);
    relationEditor.publish(null);
    reviewModal.publish({ open: false, rows: [] });
    choiceModal.publish(null);
  },
};
