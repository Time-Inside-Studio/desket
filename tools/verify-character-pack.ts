import path from 'node:path';

// This module is emitted to dist/tools; existing callers remain in tools/.
const { CharacterPack } = require('../runtime/character-pack.cjs');
const defaultRoot = path.resolve(__dirname, '../../assets');

export function verify(root: string = defaultRoot) {
  return new CharacterPack(root).validate();
}

export function run(args: string[] = process.argv.slice(2)): void {
  try {
    console.log(JSON.stringify(verify(args[0] ? path.resolve(args[0]) : undefined), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
