import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getSceneRoles, getTextParticipantIds, isSceneGroupValid } from '../src/renderer/main/platform/group-chat/scene.ts';
import { initialManifest } from '../src/renderer/main/platform/package-management/author-manifest.ts';
import { dependencyOrder, type PackageRecord } from '../src/renderer/main/platform/package-management/inventory.ts';

const roles = [
  { characterId: 'host', name: 'Host', collectionId: 'home', eligible: true },
  { characterId: 'guest', name: 'Guest', collectionId: 'home', eligible: true },
  { characterId: 'away', name: 'Away', collectionId: 'home', eligible: false },
  { characterId: 'visitor', name: 'Visitor', collectionId: 'other', eligible: true },
];
const scene = {
  id: 'room', name: 'Room', group: 'home', opening: '', collectionId: 'home', seats: ['guest', 'host', 'visitor'],
};

test('scene selection respects both collection membership and seats, including an explicitly empty selection', () => {
  const available = getSceneRoles(roles, scene);
  assert.deepEqual(available, roles.slice(0, 2));
  assert.deepEqual(getSceneRoles(roles), roles);
  const selection = {
    roles: available, scene, sceneId: scene.id, savedIds: ['visitor', 'guest', 'host'], stageSelections: {},
  };
  assert.deepEqual(getTextParticipantIds(selection), ['guest', 'host']);
  assert.deepEqual(getTextParticipantIds({ ...selection, stageSelections: { room: [] } }), []);
  assert.deepEqual(getTextParticipantIds({
    ...selection, surface: 'window', participants: [roles[0], roles[2]], stageSelections: { room: ['guest'] },
  }), ['host']);
});

test('scene availability enforces capacity, required cast and current eligibility together', () => {
  const group = { ids: ['host', 'guest'], capacity: 2, requiredCast: ['host'], roles };
  assert.equal(isSceneGroupValid(group), true);
  assert.equal(isSceneGroupValid({ ...group, ids: ['host'] }), false);
  assert.equal(isSceneGroupValid({ ...group, ids: ['host', 'guest', 'visitor'] }), false);
  assert.equal(isSceneGroupValid({ ...group, ids: ['guest', 'visitor'] }), false);
  assert.equal(isSceneGroupValid({ ...group, ids: ['host', 'away'] }), false);
  assert.equal(isSceneGroupValid({ ...group, ids: ['host', 'missing'] }), false);
});

test('batch activation visits shared dependencies once and stays within the selection', () => {
  const record = (contentHash: string, dependencies: string[]): PackageRecord => ({
    contentHash,
    activation: 'disabled',
    manifest: { packageType: 'character', packageId: contentHash, name: contentHash, version: '1.0.0' },
    locks: dependencies.map((sha256) => ({ sha256 })),
  });
  const selected = [record('first', ['base', 'external']), record('second', ['base']), record('base', [])];
  assert.deepEqual(dependencyOrder(selected).map((entry) => entry.contentHash), ['base', 'first', 'second']);
  assert.deepEqual(selected.map((entry) => entry.contentHash), ['first', 'second', 'base']);
});

test('new package manifests use the localized name and independent type-specific defaults', () => {
  const character = initialManifest('character', '新角色');
  const plugin = initialManifest('function-plugin', 'New plugin');
  assert.equal(character.name, '新角色');
  assert.equal(character.contentManifest, 'payload/character-pack.json');
  assert.equal(plugin.name, 'New plugin');
  assert.equal(plugin.contentKind, 'plugin');
  assert.equal(plugin.contentManifest, undefined);
  assert.notEqual(character.dependencies, plugin.dependencies);
});
