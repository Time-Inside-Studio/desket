import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getSceneRoles,
  getTextParticipantIds,
  isSceneGroupValid,
} from '../src/renderer/main/platform/group-chat/scene.ts';
import { initialManifest } from '../src/renderer/main/platform/package-management/author-manifest.ts';
import { dependencyOrder } from '../src/renderer/main/platform/package-management/inventory.ts';
import {
  filterLibrary,
  localizeLibrary,
  selectedVersion,
  type LibraryView,
} from '../src/renderer/main/platform/workspace/library-model.ts';

const library: LibraryView = {
  collectionRevision: 1,
  groups: [
    { id: 'home', name: '庭院' },
    { id: 'away', name: '我的收藏' },
    { id: 'ungrouped', name: '未分组' },
  ],
  items: ['home', 'away'].map((groupId) => ({
    characterId: `role-${groupId}`,
    version: 'v1',
    packageVersion: '1.0.0',
    groupId,
    name: '小猫',
    presentation: {
      collectionId: groupId,
      collectionName: '庭院',
      localized: { en: { name: 'Kitten', collectionName: 'Garden' } },
    },
  })),
};

test('switching library languages preserves original names and user-renamed groups', () => {
  const chinese = localizeLibrary(library, 'zh-CN', '未分组');
  const english = localizeLibrary(chinese, 'en', 'Ungrouped');
  assert.equal(english.items[0].name, 'Kitten');
  assert.deepEqual(
    english.groups.map((group) => group.name),
    ['Garden', '我的收藏', 'Ungrouped'],
  );
  const fallback = localizeLibrary(english, 'zh-TW', '未分組');
  assert.equal(fallback.items[0].name, '小猫');
  assert.deepEqual(
    fallback.groups.map((group) => group.name),
    ['庭院', '我的收藏', '未分組'],
  );
  assert.equal(library.items[0].originalName, undefined);
});

test('library searches match localized names and character IDs within the selected group', () => {
  const rows = localizeLibrary(library, 'en', 'Ungrouped').items.map((item) => [item]);
  assert.deepEqual([...filterLibrary(rows, '', '  ROLE-Away ').keys()], ['away']);
  assert.deepEqual([...filterLibrary(rows, 'home', 'kitten').keys()], ['home']);
  assert.equal(filterLibrary(rows, 'away', 'role-home').size, 0);
});

test('library version selection prefers a valid request, then the current version, then the first', () => {
  const versions = [{ version: 'first' }, { version: 'current', current: true }, { version: 'requested' }];
  assert.equal(selectedVersion(versions, 'requested'), 'requested');
  assert.equal(selectedVersion(versions, 'missing'), 'current');
  assert.equal(selectedVersion(versions.slice(0, 1)), 'first');
});

const roles = [
  { characterId: 'host', name: 'Host', collectionId: 'home', eligible: true },
  { characterId: 'guest', name: 'Guest', collectionId: 'home', eligible: true },
  { characterId: 'away', name: 'Away', collectionId: 'home', eligible: false },
  { characterId: 'visitor', name: 'Visitor', collectionId: 'other', eligible: true },
];
const scene = {
  id: 'room',
  name: 'Room',
  group: 'home',
  opening: '',
  collectionId: 'home',
  seats: ['guest', 'host', 'visitor'],
};

test('scene selection respects both collection membership and seats, including an explicitly empty selection', () => {
  const available = getSceneRoles(roles, scene);
  assert.deepEqual(available, roles.slice(0, 2));
  assert.deepEqual(getSceneRoles(roles), roles);
  const selection = {
    roles: available,
    scene,
    sceneId: scene.id,
    savedIds: ['visitor', 'guest', 'host'],
    stageSelections: {},
  };
  assert.deepEqual(getTextParticipantIds(selection), ['guest', 'host']);
  assert.deepEqual(getTextParticipantIds({ ...selection, stageSelections: { room: [] } }), []);
  assert.deepEqual(
    getTextParticipantIds({
      ...selection,
      surface: 'window',
      participants: [roles[0], roles[2]],
      stageSelections: { room: ['guest'] },
    }),
    ['host'],
  );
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
  const record = (contentHash: string, dependencies: string[]) => ({
    contentHash,
    locks: dependencies.map((sha256) => ({ sha256 })),
  });
  const selected = [record('first', ['base', 'external']), record('second', ['base']), record('base', [])];
  assert.deepEqual(
    dependencyOrder(selected).map((entry) => entry.contentHash),
    ['base', 'first', 'second'],
  );
  assert.deepEqual(
    selected.map((entry) => entry.contentHash),
    ['first', 'second', 'base'],
  );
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
