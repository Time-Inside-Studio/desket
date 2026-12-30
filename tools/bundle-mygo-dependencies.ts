import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';

export function packageLicense(metadata: { license?: unknown; licenses?: unknown }): string | undefined {
  if (typeof metadata.license === 'string' && metadata.license.trim()) return metadata.license.trim();
  if (Array.isArray(metadata.licenses)) {
    const values = metadata.licenses
      .map((entry) => (entry && typeof entry === 'object' ? (entry as { type?: unknown }).type : undefined))
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim());
    if (values.length) return [...new Set(values)].join(' OR ');
  }
  return undefined;
}

export async function bundleSharedChat(stage: string) {
  const directory = join(stage, 'dist/runtime/shared-chat');
  const entry = join(directory, 'host.cjs');
  const included = ['context', 'desktop', 'directory', 'memory', 'service', 'stage-faces', 'store'].map((name) =>
    join(directory, name + '.cjs'),
  );
  if (![entry, ...included].every(existsSync)) return;
  const members = new Set([entry, ...included].map((file) => resolve(file)));
  for (const folder of ['dist/runtime', 'dist/host', 'tools']) {
    const base = join(stage, folder);
    if (!existsSync(base)) continue;
    for (const item of readdirSync(base, { recursive: true, withFileTypes: true })) {
      if (!item.isFile() || !/\.(?:cjs|js)$/.test(item.name)) continue;
      const file = resolve(item.parentPath, item.name),
        source = readFileSync(file, 'utf8');
      if (members.has(file)) {
        if (/\b(?:__dirname|__filename)\b/.test(source)) return;
        continue;
      }
      for (const match of source.matchAll(/(?:require|import)\s*\(([^)]*shared-chat[^)]*)\)/g)) {
        if (!/^\s*(['"])[^'"]+\1\s*$/.test(match[1])) return;
      }
      for (const match of source.matchAll(/(['"])(\.{1,2}\/[^'"\r\n]+)\1/g)) {
        if (members.has(resolve(dirname(file), match[2])) && resolve(dirname(file), match[2]) !== resolve(entry))
          return;
      }
    }
  }
  const result = await build({
    absWorkingDir: stage,
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    write: false,
    metafile: true,
    plugins: [
      {
        name: 'shared-chat-boundary',
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, (args) => {
            if (args.kind === 'entry-point') return;
            const file = resolve(args.resolveDir, args.path);
            return members.has(file) ? { path: file } : { path: args.path, external: true };
          });
        },
      },
    ],
  });
  const bundled = new Set(Object.keys(result.metafile.inputs).map((file) => resolve(stage, file)));
  if (!included.every((file) => bundled.has(resolve(file)))) return;
  writeFileSync(entry, result.outputFiles[0].text, 'utf8');
  for (const file of included) unlinkSync(file);
}

export async function bundleDependencies(stage: string, installed: string, shim: string) {
  const requireDependency = createRequire(join(installed, 'package.json'));
  const { dependencies } = requireDependency('./package.json');
  const vendor = join(stage, 'dist/vendor');
  mkdirSync(vendor, { recursive: true });
  const paths = new Map<string, string>();
  const packages = new Set<string>(Object.keys(dependencies));
  const esm = new Set(['ai', '@ai-sdk/openai-compatible', '@tencent-connect/qqbot-nodejs']);
  const wasmPackage = '@jitl/quickjs-wasmfile-release-sync';

  function copy(source: string, target: string) {
    mkdirSync(dirname(join(vendor, target)), { recursive: true });
    cpSync(source, join(vendor, target));
  }

  copy(shim, 'desket-host.cjs');
  paths.set('desket-host', 'desket-host.cjs');
  copy(requireDependency.resolve(wasmPackage + '/wasm'), 'quickjs.wasm');
  paths.set(wasmPackage + '/wasm', 'quickjs.wasm');
  const native = '@koromix/koffi-' + process.platform + '-' + process.arch;
  const koffiRoot = dirname(requireDependency.resolve('koffi'));
  copy(join(koffiRoot, 'src/koffi/index.cjs'), 'koffi/src/koffi/index.cjs');
  // Koffi's bare @koromix import can resolve a different version outside the bundle.
  const loader = join(vendor, 'koffi/src/koffi/src/static.cjs');
  mkdirSync(dirname(loader), { recursive: true });
  writeFileSync(loader, `exports.loadStatic = () => require('../../../../${native}/index.js');\n`);
  const nativeEntry = requireDependency.resolve(native);
  copy(nativeEntry, native + '/index.js');
  const nativeBinary = process.platform + '_' + process.arch + '/koffi.node';
  copy(join(dirname(nativeEntry), nativeBinary), native + '/' + nativeBinary);
  paths.set('koffi', 'koffi/src/koffi/index.cjs');
  packages.add(native);

  for (const name of [...Object.keys(dependencies), wasmPackage + '/emscripten-module']) {
    if (name === 'koffi' || name === '@ai-sdk/openai-compatible') continue;
    const format = esm.has(name) ? 'esm' : 'cjs';
    const file =
      name === 'ai'
        ? 'ai-runtime.mjs'
        : name.replace(/^@/, '').replaceAll('/', '-') + (format === 'esm' ? '.mjs' : '.cjs');
    // The connector's require entry uses exports in .js files marked as ESM.
    // Select its import entry and let esbuild emit the CommonJS wrapper for the host.
    const contents =
      name === '@tencent-connect/qqbot-connector'
        ? 'export { startQrConnect } from "@tencent-connect/qqbot-connector";'
        : name === 'ai'
          ? 'export { generateText, isStepCount } from "ai"; export { createOpenAICompatible } from "@ai-sdk/openai-compatible";'
          : format === 'esm'
            ? `export * from ${JSON.stringify(name)};`
            : `module.exports = require(${JSON.stringify(name)});`;
    const result = await build({
      stdin: {
        contents,
        resolveDir: installed,
      },
      absWorkingDir: installed,
      outfile: join(vendor, file),
      bundle: true,
      platform: 'node',
      format,
      target: 'node24',
      minifyWhitespace: true,
      minifySyntax: true,
      // The SDK imports ws, whose bundled CommonJS code requires Node built-ins at module load.
      banner:
        name === '@tencent-connect/qqbot-nodejs'
          ? {
              js: 'import { createRequire as createSdkRequire } from "node:module"; const require = createSdkRequire(import.meta.url);',
            }
          : undefined,
      minifyIdentifiers: name !== '@tencent-connect/qqbot-nodejs',
      legalComments: 'eof',
      metafile: true,
    });
    paths.set(name, file);
    if (name === 'ai') paths.set('@ai-sdk/openai-compatible', file);
    for (const input of Object.keys(result.metafile.inputs)) {
      const match = input.match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//);
      if (match) packages.add(match[1]);
    }
  }
  const notices = Object.fromEntries(
    [...packages].sort().map((name) => {
      const directory = join(installed, 'node_modules', name);
      const metadata = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
      const { version, author } = metadata;
      const license = packageLicense(metadata);
      const files = readdirSync(directory).filter(
        (file) => /^(?:licen[cs]e|notice|copying)(?:[.-].*)?$/i.test(file) && statSync(join(directory, file)).isFile(),
      );
      const notice =
        files.map((file) => readFileSync(join(directory, file), 'utf8')).join('\n') ||
        [name, typeof author === 'string' ? author : author?.name, license].filter(Boolean).join('\n');
      return [name, { version, license, notice }];
    }),
  );
  writeFileSync(join(vendor, 'notices.json'), JSON.stringify(notices, null, 2) + '\n', 'utf8');

  await bundleSharedChat(stage);
  for (const directory of ['dist/runtime', 'dist/host']) {
    const base = join(stage, directory);
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.(?:cjs|js)$/.test(entry.name)) continue;
      // Go evaluates these scripts inside WebView with its own require shim.
      if (directory === 'dist/host' && entry.name.endsWith('-preload.cjs')) continue;
      const input = join(entry.parentPath, entry.name);
      const source = readFileSync(input, 'utf8');
      if (![...paths.keys()].some((name) => source.includes("'" + name + "'") || source.includes('"' + name + '"')))
        continue;
      const result = await build({
        absWorkingDir: stage,
        entryPoints: [input],
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        target: 'node24',
        logOverride: { 'duplicate-object-key': 'silent' },
        plugins: [
          {
            name: 'desket-vendor',
            setup(builder) {
              builder.onResolve({ filter: /.*/ }, (args) => {
                if (args.kind === 'entry-point') return;
                const file = paths.get(args.path);
                const path = file
                  ? './' + relative(dirname(input), resolve(vendor, file)).replaceAll('\\', '/')
                  : args.path;
                return { path, external: true };
              });
            },
          },
        ],
      });
      writeFileSync(input, result.outputFiles[0].text, 'utf8');
    }
  }
}
