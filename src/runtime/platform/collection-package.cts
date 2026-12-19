// First-class collection package contract for the v4 resource model.
const fs = require('node:fs');
const path = require('node:path');

const C = require('./package-contract.cjs');
const Scenes = require('./collection-scenes.cjs');

const FORMAT = 'desket-collection-package';
const VERSION = 1;
const ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/;
const COLLECTION_ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const MAX_MEMBERS = 512;
const MAX_ENTRYPOINTS = 16;
type ScopedDocument = { collectionId?: string; scope?: { collectionId?: string }; [key:string]: unknown };
type CollectionDocuments = Record<string, unknown> & { scenes?: unknown; relations?: unknown; worldbook?: unknown; theme?: ScopedDocument; ui?: ScopedDocument };

function fail(message) {
  throw C.fault('pkg-collection-contract', { message });
}

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(label);
  return value;
}

function text(value, max, label) {
  if (typeof value !== 'string' || value.length === 0 || value.length > max || /[\0\x00-\x1f]/.test(value)) {
    fail(label);
  }
  return value;
}

function identifier(value, label) {
  if (typeof value !== 'string' || !ID.test(value)) fail(label);
  return value;
}

function entrypoint(value, label) {
  if (typeof value !== 'string') fail(label);
  try {
    return C.relative(value);
  } catch {
    fail(label);
  }
}

function validateMember(value) {
  object(value, 'collection-member');
  const keys = Object.keys(value);
  if (!keys.every((key) => ['characterId', 'entityId', 'displayName'].includes(key))) fail('collection-member-fields');
  identifier(value.characterId, 'collection-member-character');
  if (value.entityId !== undefined) identifier(value.entityId, 'collection-member-entity');
  if (value.displayName !== undefined) text(value.displayName, 120, 'collection-member-name');
  return structuredClone(value);
}

function validate(value) {
  object(value, 'collection-manifest');
  if (value.format !== FORMAT || value.version !== VERSION) fail('collection-manifest-version');
  const allowed = ['format', 'version', 'collectionId', 'name', 'description', 'members', 'entrypoints'];
  if (!Object.keys(value).every((key) => allowed.includes(key))) fail('collection-manifest-fields');
  if (typeof value.collectionId !== 'string' || !COLLECTION_ID.test(value.collectionId)) fail('collection-id');
  text(value.name, 120, 'collection-name');
  if (value.description !== undefined) text(value.description, 2000, 'collection-description');
  if (!Array.isArray(value.members) || value.members.length === 0 || value.members.length > MAX_MEMBERS) fail('collection-members');
  const members = value.members.map(validateMember);
  const memberIds = new Set();
  for (const member of members) {
    if (memberIds.has(member.characterId)) fail('collection-member-duplicate');
    memberIds.add(member.characterId);
  }
  const entries = object(value.entrypoints, 'collection-entrypoints');
  const entryKeys = Object.keys(entries);
  if (entryKeys.length === 0 || entryKeys.length > MAX_ENTRYPOINTS) fail('collection-entrypoints');
  if (!entryKeys.every((key) => ['relations', 'worldbook', 'timeline', 'theme', 'ui', 'scenes', 'archive'].includes(key))) fail('collection-entrypoint-name');
  const normalizedEntrypoints = {};
  for (const key of entryKeys) normalizedEntrypoints[key] = entrypoint(entries[key], 'collection-entrypoint-path');
  return {
    format: FORMAT,
    version: VERSION,
    collectionId: value.collectionId,
    name: value.name,
    ...(value.description === undefined ? {} : { description: value.description }),
    members,
    entrypoints: normalizedEntrypoints,
  };
}

function readJSON(root, relative) {
  const absolute = path.resolve(root, relative);
  const base = path.resolve(root);
  const relativeToRoot = path.relative(base, absolute);
  if (!relativeToRoot || relativeToRoot.startsWith('..' + path.sep) || path.isAbsolute(relativeToRoot)) fail('collection-entrypoint-path');
  const stat = fs.statSync(absolute);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024) fail('collection-entrypoint-size');
  return JSON.parse(fs.readFileSync(absolute, 'utf8'));
}

function validateScopedDocument(value, collectionId, label) {
  object(value, label);
  if (value.collectionId !== collectionId) fail(label + '-identity');
  return structuredClone(value);
}

function validateWorldbook(value, collectionId, name) {
  validateScopedDocument(value, collectionId, 'collection-worldbook');
  try {
    require('../collection-worldbook.cjs').packageBase(collectionId, name, value);
  } catch {
    fail('collection-worldbook-content');
  }
  return structuredClone(value);
}

function validateRelations(value, collectionId) {
  const { nodes = [], edges = [], sources = {} } = validateScopedDocument(value, collectionId, 'collection-relations');
  if (!Array.isArray(nodes) || nodes.length > 300 || !Array.isArray(edges) || edges.length > 2000) fail('collection-relations-size');
  const ids = new Set(), entities = new Set(), edgeIds = new Set();
  for (const node of nodes) {
    object(node, 'collection-relation-node');
    text(node.id, 160, 'collection-relation-node-id');
    text(node.name, 120, 'collection-relation-node-name');
    if (ids.has(node.id)) fail('collection-relation-node-duplicate');
    ids.add(node.id);
    if (node.entityId !== undefined) {
      const entity = require('./series-identities.cjs').canonical(identifier(node.entityId, 'collection-relation-entity'));
      if (entities.has(entity)) fail('collection-relation-entity-duplicate');
      entities.add(entity);
    }
    if (node.characterId !== undefined) identifier(node.characterId, 'collection-relation-character');
    if (node.role !== undefined) text(node.role, 200, 'collection-relation-role');
  }
  const evidence = Object.entries(object(sources, 'collection-relation-sources'));
  if (evidence.length > 3000) fail('collection-relation-sources-size');
  for (const [id, source] of evidence) {
    text(id, 160, 'collection-relation-source-id');
    const sourceRecord = object(source, 'collection-relation-source') as { title: unknown; text?: unknown };
    text(sourceRecord.title, 160, 'collection-relation-source-title');
    if (typeof sourceRecord.text !== 'string' || !sourceRecord.text.trim() || sourceRecord.text.length > 6000) fail('collection-relation-source-text');
  }
  for (const edge of edges) {
    object(edge, 'collection-relation-edge');
    text(edge.id, 160, 'collection-relation-edge-id');
    text(edge.label, 120, 'collection-relation-edge-label');
    if (edgeIds.has(edge.id) || !ids.has(edge.source) || !ids.has(edge.target) || edge.source === edge.target) fail('collection-relation-edge-endpoints');
    edgeIds.add(edge.id);
    if (edge.text !== undefined && (typeof edge.text !== 'string' || edge.text.length > 6000)) fail('collection-relation-edge-text');
    if (edge.spoiler !== undefined && typeof edge.spoiler !== 'boolean') fail('collection-relation-edge-spoiler');
    if (edge.sourceIds !== undefined && (!Array.isArray(edge.sourceIds) || edge.sourceIds.length > 100 || edge.sourceIds.some(id => typeof id !== 'string' || !Object.hasOwn(sources, id)))) fail('collection-relation-edge-sources');
  }
  return { nodes, edges, sources };
}

function load(root, manifestPath = 'payload/collection.json', index) {
  return loadPayload(path.join(root, 'payload'), manifestPath, index);
}

function loadPayload(source, manifestPath, index) {
  const read = relative => readJSON(source, C.relative(relative).slice('payload/'.length));
  const manifest = validate(read(manifestPath));
  const documents: CollectionDocuments = {};
  let sceneCatalog;
  for (const [kind, relative] of Object.entries(manifest.entrypoints)) {
    const value = read(relative);
    if (kind === 'scenes') {
      documents.scenes = Scenes.validate(value, manifest.collectionId);
      sceneCatalog = Scenes.resolveCatalogPayload(source, documents.scenes as Parameters<typeof Scenes.resolveCatalogPayload>[1], index);
    } else if (kind === 'relations') {
      validateRelations(value, manifest.collectionId);
      documents.relations = value;
    } else if (kind === 'worldbook') {
      documents.worldbook = validateWorldbook(value, manifest.collectionId, manifest.name);
    } else if (['timeline', 'theme', 'ui'].includes(kind)) {
      documents[kind] = validateScopedDocument(value, manifest.collectionId, 'collection-' + kind) as ScopedDocument;
      if (kind === 'timeline' && value.format === 'desket-story-timeline') {
        try { require('../core-story-timeline.cjs').compileTimeline(value); }
        catch (error) { fail((error as Error).message); }
      }
    } else {
      documents[kind] = structuredClone(value);
    }
  }
  if (documents.theme?.scope?.collectionId !== undefined && documents.theme.scope.collectionId !== manifest.collectionId) {
    fail('collection-theme-scope');
  }
  if (documents.ui?.scope?.collectionId !== undefined && documents.ui.scope.collectionId !== manifest.collectionId) {
    fail('collection-ui-scope');
  }
  return { manifest, documents, ...(sceneCatalog ? {scenes:sceneCatalog.scenes, sceneDefaults:sceneCatalog.defaults} : {}) };
}

module.exports = { FORMAT, VERSION, validate, validateRelations, validateWorldbook, load, loadPayload };
