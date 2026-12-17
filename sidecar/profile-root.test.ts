import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareProfileRoot } from './profile-root';

test('new profiles start empty and reject old or nested profile roots', () => {
  const parent = mkdtempSync(join(tmpdir(), 'desket-profile-root-'));
  try {
    const old = join(parent, 'old');
    const fresh = join(parent, 'fresh');
    prepareProfileRoot(old);
    const marker = join(old, 'desket-profile-version');
    writeFileSync(marker, '4\n', 'utf8');
    writeFileSync(join(old, 'existing.json'), '{"preserved":true}', 'utf8');
    expect(() => prepareProfileRoot(old)).toThrow();
    expect(() => prepareProfileRoot(join(old, 'nested'))).toThrow();
    expect(readFileSync(marker, 'utf8')).toBe('4\n');
    expect(readFileSync(join(old, 'existing.json'), 'utf8')).toBe('{"preserved":true}');
    expect(existsSync(join(old, 'nested'))).toBe(false);
    prepareProfileRoot(fresh);
    expect(readFileSync(join(fresh, 'desket-profile-version'), 'utf8')).toBe('5\n');
    prepareProfileRoot(fresh);
    expect(() => prepareProfileRoot(join(fresh, 'nested'))).toThrow();
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
