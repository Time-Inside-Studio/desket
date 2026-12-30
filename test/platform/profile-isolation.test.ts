import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { prepareProfileRoot } from '../../sidecar/profile-root';
import { parseLaunchOptions } from '../../tools/mygo-launch-options';

function projectRoot(context: TestContext) {
  const base = realpathSync(tmpdir());
  const root = mkdtempSync(join(base, 'desket-isolation-'));
  context.after(() => {
    assert.equal(dirname(realpathSync(root)), base);
    assert.ok(basename(root).startsWith('desket-isolation-'));
    rmSync(root, { recursive: true });
  });
  return root;
}

test('development starts a separate v5 profile and reopens only its own data', (context) => {
  const root = projectRoot(context);
  const former = join(root, 'output', 'platform-dev-data-mygo-v4');
  mkdirSync(former, { recursive: true });
  writeFileSync(join(former, 'desket-profile-version'), '4\n', 'utf8');
  writeFileSync(join(former, 'state.json'), '{"sample":"original"}', 'utf8');
  const { profile } = parseLaunchOptions(['--frontend-dev'], root);
  assert.equal(profile, join(root, 'output', 'platform-dev-data-mygo-v5'));
  prepareProfileRoot(profile);
  assert.deepEqual(readdirSync(profile), ['desket-profile-version']);
  assert.equal(readFileSync(join(profile, 'desket-profile-version'), 'utf8'), '5\n');
  writeFileSync(join(profile, 'state.json'), '{"sample":"new"}', 'utf8');
  prepareProfileRoot(parseLaunchOptions([], root).profile);
  assert.equal(readFileSync(join(profile, 'state.json'), 'utf8'), '{"sample":"new"}');
  assert.equal(readFileSync(join(former, 'state.json'), 'utf8'), '{"sample":"original"}');
});

test('an explicitly selected populated legacy directory keeps all original bytes', (context) => {
  const root = projectRoot(context);
  const former = join(root, 'former');
  mkdirSync(former);
  writeFileSync(join(former, 'state.json'), '{"sample":"original"}', 'utf8');
  assert.throws(() => prepareProfileRoot(parseLaunchOptions(['--profile-root', former], root).profile), /Desket v5/);
  assert.deepEqual(readdirSync(former), ['state.json']);
  writeFileSync(join(former, 'desket-profile-version'), '4\n', 'utf8');
  assert.throws(() => prepareProfileRoot(parseLaunchOptions([`--profile-root=${former}`], root).profile), /Desket v5/);
  assert.equal(readFileSync(join(former, 'desket-profile-version'), 'utf8'), '4\n');
  assert.equal(readFileSync(join(former, 'state.json'), 'utf8'), '{"sample":"original"}');
});
