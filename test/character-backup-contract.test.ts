import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCharacterBackupRequest, type CharacterBackupRequest } from '../src/shared/contracts/character-backup';

test('character backup requests validate groups and restoration tokens', () => {
  const valid: CharacterBackupRequest[] = [
    ['inventory'],
    ['preview'],
    ['export', { groups: ['state', 'journal'] }],
    ['restore', { groups: ['state'], token: 'abc-123' }],
  ];
  for (const [command, input] of valid) assert.equal(isCharacterBackupRequest(command, input), true, command);
  for (const [command, input] of [
    ['preview', []],
    ['export', null],
    ['export', { groups: ['state', 'state'] }],
    ['export', { groups: ['settings'] }],
    ['export', { groups: [], unexpected: true }],
    ['restore', { groups: ['state'], token: '../file' }],
    ['restore', { groups: ['state'] }],
    ['unknown', {}],
  ] as const) {
    assert.equal(isCharacterBackupRequest(command, input), false, command);
  }
});
