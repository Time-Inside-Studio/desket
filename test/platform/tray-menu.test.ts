import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(`${process.cwd()}/test/platform/tray-menu.test.ts`);
const TrayMenu: {
  displayName(
    role: { characterId: string; version: string },
    items: Array<{
      characterId: string;
      version: string;
      name?: string;
      presentation?: { localized?: Record<string, { name?: string }> };
    }>,
    locale: string,
  ): string;
  roleLabel(
    role: { characterId: string; version: string; phase: string; visible: boolean; surface?: string },
    items: Array<{
      characterId: string;
      version: string;
      name?: string;
      presentation?: { localized?: Record<string, { name?: string }> };
    }>,
    locale: string,
    hiddenLabel: string,
    phaseLabel: string,
  ): string;
  launchChoices(
    items: Array<{ characterId: string; version: string; current?: boolean; builtin?: boolean }>,
    active: Array<{ characterId: string }>,
  ): Array<{ characterId: string }>;
} = require('../../src/runtime/platform/tray-menu.cts');

test('tray menu helpers choose localized current role names and eligible launches', () => {
  const items = [
    {
      characterId: 'role.a',
      version: '1',
      name: 'A',
      current: true,
      presentation: { localized: { en: { name: 'Alpha' } } },
    },
    { characterId: 'role.a', version: '2', name: 'A newer', current: true },
    { characterId: 'role.b', version: '1', name: 'Beta', builtin: true },
    { characterId: 'role.c', version: '1', name: 'Candidate' },
  ];
  const active = [
    { characterId: 'role.a', version: '1', phase: 'running', visible: false, surface: 'pet', leaseHeld: true },
  ];
  assert.equal(TrayMenu.displayName(active[0], items, 'en'), 'Alpha');
  assert.equal(TrayMenu.roleLabel(active[0], items, 'en', 'Hidden', 'Running'), 'Alpha · Hidden');
  assert.deepEqual(
    TrayMenu.launchChoices(items, active).map((item: { characterId: string }) => item.characterId),
    ['role.b', 'role.c'],
  );
});
