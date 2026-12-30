import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const defaultUpstream = resolve(import.meta.dirname, '../../desket-core');
const destination = resolve(import.meta.dirname, '../src/shared/core');
const modules = [
  'appearance-actor',
  'appearance-capabilities',
  'appearance-input',
  'appearance-meaning',
  'appearance-outcome',
  'appearance-recovery',
  'appearance-requests',
  'appearance-rules',
  'appearance-transition',
  'chat-wardrobe',
  'canon-factory',
  'generic-canon',
  'generic-facts',
  'group-dialogue',
  'im-chat',
  'dialogue-plan',
  'persona-style',
  'premise-check',
  'character-state',
  'collection-worldbook-model',
  'interaction-runtime',
  'substate-catalog',
  'touch-library',
  'appearance-dialogue',
  'appearance-turn',
  'memory-concepts',
  'model-routes',
  'model-routing',
  'role-dialogue',
  'appearance-selection',
  'interaction-regions',
  'wardrobe-catalog',
  'wardrobe-draft',
  'collection-worldbook',
  'companion-runtime',
  'companion-store',
  'dialogue-turn',
  'expression',
  'important-events',
  'memory-runtime',
  'mood-plan',
  'proactive-config',
  'proactive-runtime',
  'reminders-runtime',
  'touch-dialogue',
  'appearance-frame',
  'care-policy',
  'chat-assist',
  'chat-input',
  'chat-session',
  'daily-factory',
  'descriptions',
  'github-distribution',
  'diagnostics',
  'dialogue-context',
  'dialogue-tools',
  'dialogue-engine',
  'dialogue-packet',
  'dialogue-result',
  'dialogue-stream',
  'generation-limits',
  'host',
  'local-dialogue',
  'memory-recall',
  'model-content',
  'model-dialogue',
  'model-providers',
  'model-wire',
  'structured-dialogue',
  'model-prompts',
  'reality-context',
  'story-timeline',
  'persona-defaults',
  'platform-adapter',
  'portable-profile',
  'presentation',
  'presentation-ir',
  'presentation-plan',
  'role-interactions',
  'role-settings',
  'role-state',
  'routine-policy',
  'runtime',
  'runtime-registry',
  'session-store',
  'snapshot-value',
  'wire',
  'worldbook',
];
const files = modules.map((name) => `${name}.ts`);
const manifest = 'snapshot.json';

function read(directory: string, file: string) {
  return readFileSync(join(directory, file), 'utf8').replaceAll('\r\n', '\n');
}

function snapshot(source: string) {
  return files.map((file) => ({ file, content: read(source, file) }));
}

function metadata(version: string, entries: ReturnType<typeof snapshot>, commit?: string) {
  const sha256 = Object.fromEntries(
    entries.map(({ file, content }) => [file, createHash('sha256').update(content).digest('hex')]),
  );
  return JSON.stringify({ name: '@desket/core', version, ...(commit ? { commit } : {}), sha256 }, null, 2) + '\n';
}

export function verifySnapshot() {
  const stored = read(destination, manifest);
  const { version, commit } = JSON.parse(stored);
  const unexpected = readdirSync(destination).filter((file) => file !== manifest && !files.includes(file));
  if (
    (commit !== undefined && (typeof commit !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit))) ||
    unexpected.length ||
    stored !== metadata(version, snapshot(destination), commit)
  ) {
    throw Error('Desket Core snapshot mismatch. Review src/shared/core and run bun run core:sync.');
  }
}

if (import.meta.main) {
  const mode = process.argv[2];
  if (mode === 'verify') {
    if (process.argv.length !== 3) throw Error('verify does not accept options.');
    verifySnapshot();
  } else {
    if (mode !== 'sync' && mode !== 'check') throw Error('Expected sync, check or verify.');
    let upstream = defaultUpstream;
    let ref: string | undefined;
    let worktree = false;
    const seen = new Set<string>();
    for (const argument of process.argv.slice(3)) {
      const option = argument.split('=', 1)[0];
      if (seen.has(option)) throw Error(`Duplicate option: ${option}`);
      seen.add(option);
      if (argument.startsWith('--source=') && argument.slice(9).trim()) upstream = resolve(argument.slice(9));
      else if (argument.startsWith('--ref=') && argument.slice(6).trim()) ref = argument.slice(6);
      else if (argument === '--worktree') worktree = true;
      else throw Error(`Invalid option: ${argument}`);
    }
    if (worktree && ref) throw Error('--worktree and --ref cannot be combined.');
    if (!worktree && !ref && existsSync(join(destination, manifest))) {
      ref = JSON.parse(read(destination, manifest)).commit;
    }
    if (
      ref !== undefined &&
      (typeof ref !== 'string' ||
        !ref.trim() ||
        ref.startsWith('-') ||
        [...ref].some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127))
    ) {
      throw Error('Invalid git ref.');
    }
    let commit: string | undefined;
    let readSource = (file: string) => read(upstream, file);
    if (ref) {
      commit = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], {
        cwd: upstream,
        encoding: 'utf8',
      }).trim();
      if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) throw Error('Invalid resolved git commit.');
      readSource = (file: string) =>
        execFileSync('git', ['show', `${commit}:${file}`], {
          cwd: upstream,
          encoding: 'utf8',
          maxBuffer: 16 * 1024 * 1024,
        }).replaceAll('\r\n', '\n');
    }
    const { name, version } = JSON.parse(readSource('package.json'));
    if (name !== '@desket/core' || typeof version !== 'string' || !version)
      throw Error('Expected source to contain @desket/core.');
    const entries = files.map((file) => ({ file, content: readSource(`src/${file}`) }));
    const expected = metadata(
      version,
      entries,
      worktree && mode === 'check' ? JSON.parse(read(destination, manifest)).commit : commit,
    );
    if (mode === 'sync') {
      mkdirSync(destination, { recursive: true });
      for (const { file, content } of [...entries, { file: manifest, content: expected }]) {
        const target = join(destination, file);
        if (!existsSync(target) || read(destination, file) !== content) writeFileSync(target, content, 'utf8');
      }
    }
    verifySnapshot();
    if (read(destination, manifest) !== expected) throw Error('Desket Core changed. Run bun run core:sync.');
  }
  console.log(`Desket Core: ${files.length} modules verified (${mode}).`);
}
