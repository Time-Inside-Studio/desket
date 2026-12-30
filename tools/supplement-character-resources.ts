import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const semver = require('semver');

export const CHARACTER_RESOURCES = [
  { id: 'buchi', source: 'Breaktime_button_buchi.png' },
  { id: 'kitanomon', source: 'Breaktime_button_kitanomon.png' },
  { id: 'kumade', source: 'Breaktime_button_kumade.png' },
  { id: 'sasakichi', source: 'Breaktime_button_sasakichi.png' },
  { id: 'shishido', source: 'Breaktime_button_shishidou.png' },
  { id: 'tojiro', source: 'Breaktime_button_tojirou.png' },
  { id: 'yukinojo', source: 'Breaktime_button_yukinojou.png' },
] as const;

const SLEEP_BINDING_ROLES = ['buchi', 'kitanomon', 'sasakichi', 'shishido', 'yukinojo'] as const;
const EYE_REFERENCE_ROLES = ['kumade', 'tojiro'] as const;
const POSES = ['standing', 'sitting'] as const;

type EyeBinding = {
  pose: (typeof POSES)[number];
  sleep: string;
  blink: string;
  sleepLabel: string;
  blinkLabel: string;
};
type PackageSummary = {
  packageId: string;
  oldVersion: string;
  version: string;
  archive: string;
  sourceArchiveHash: string;
  sourceImage: string;
  sourceImageSha256: string;
  sourceImageBytes: number;
  imageDimensions: { width: number; height: number };
  badge: string;
  badgeCreated: boolean;
  toolbarActionsPreserved: true;
  eyeBindings: EyeBinding[];
  optionalMissing: unknown;
  archiveHash: string;
  contentHash: string;
  checkedContent: unknown;
};
type SupplementReport = {
  format: string;
  version: number;
  sourceProjects: string;
  sourceArchives: string;
  imageDirectory: string;
  referenceBindings: Array<{ characterId: string; bindings: EyeBinding[] }>;
  packages: PackageSummary[];
};
type PackageCli = {
  run(
    args: string[],
  ): Promise<{
    manifest: { packageId: string; version: string; publisherId: string };
    archiveHash: string;
    contentHash: string;
    content: { states: Array<{ pose: string; outfit: string; optionalMissing: string[] }> };
  }>;
};

export function pngDimensions(bytes: Buffer): { width: number; height: number } {
  if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
    throw Error('Resource is not a PNG image');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

export function nextPatchVersion(version: string): string {
  const next = semver.inc(version, 'patch');
  if (!next) throw Error(`Package version cannot be advanced: ${version}`);
  return next;
}

function hash(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function writeJson(file: string, value: unknown): void {
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function verifyTree(directory: string): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    const stat = lstatSync(file);
    if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink !== 1))
      throw Error(`Project contains a linked file: ${file}`);
    if (stat.isDirectory()) verifyTree(file);
    else if (!stat.isFile()) throw Error(`Project contains an unsupported entry: ${file}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function eyeBindings(directory: string, role: string, addSleep: boolean): EyeBinding[] {
  const file = join(directory, 'payload', 'appearance.json');
  const appearance: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (
    !isRecord(appearance) ||
    !isRecord(appearance.composition) ||
    !isRecord(appearance.composition.assets) ||
    !isRecord(appearance.composition.poses)
  )
    throw Error(`Appearance composition is invalid: ${role}`);
  const assets = appearance.composition.assets;
  const poses = appearance.composition.poses;
  const result: EyeBinding[] = [];
  for (const pose of POSES) {
    const poseData = poses[pose];
    if (!isRecord(poseData) || !isRecord(poseData.runtimeEyes))
      throw Error(`Runtime eye bindings are missing for ${role}/${pose}`);
    const runtimeEyes = poseData.runtimeEyes;
    const expectedEye = Object.entries(assets).find(
      ([, asset]) =>
        isRecord(asset) &&
        asset.category === 'eyes' &&
        asset.pose === pose &&
        typeof asset.label === 'string' &&
        asset.label.endsWith('闭眼_3'),
    );
    const blinkId = runtimeEyes.blink;
    if (!expectedEye || typeof blinkId !== 'string') throw Error(`Closed-eye assets are missing for ${role}/${pose}`);
    const [sleepId, sleepAsset] = expectedEye;
    const blinkAsset = assets[blinkId];
    if (
      !isRecord(sleepAsset) ||
      typeof sleepAsset.file !== 'string' ||
      !existsSync(join(directory, 'payload', sleepAsset.file)) ||
      sleepAsset.pose !== pose ||
      sleepAsset.category !== 'eyes' ||
      typeof sleepAsset.label !== 'string' ||
      !sleepAsset.label.endsWith('闭眼_3')
    )
      throw Error(`Sleep image reference is invalid for ${role}/${pose}`);
    if (
      !isRecord(blinkAsset) ||
      typeof blinkAsset.file !== 'string' ||
      !existsSync(join(directory, 'payload', blinkAsset.file)) ||
      blinkAsset.pose !== pose ||
      blinkAsset.category !== 'eyes' ||
      typeof blinkAsset.label !== 'string' ||
      !blinkAsset.label.endsWith('闭眼_1')
    )
      throw Error(`Blink image reference is invalid for ${role}/${pose}`);
    if (addSleep) {
      if (Object.hasOwn(runtimeEyes, 'sleep')) throw Error(`Sleep binding already exists for ${role}/${pose}`);
      runtimeEyes.sleep = sleepId;
    } else if (runtimeEyes.sleep !== sleepId) {
      throw Error(`Reference sleep binding differs for ${role}/${pose}`);
    }
    result.push({
      pose,
      sleep: sleepId,
      blink: blinkId,
      sleepLabel: String(sleepAsset.label),
      blinkLabel: String(blinkAsset.label),
    });
  }
  if (addSleep) writeJson(file, appearance);
  return result;
}

export async function supplementCharacters(options: {
  workspace: string;
  projects: string;
  originalDirectory: string;
  output: string;
}): Promise<SupplementReport> {
  const workspace = resolve(options.workspace);
  const output = resolve(options.output);
  const root = resolve(workspace, 'output');
  if (!output.startsWith(root + '/') && !output.startsWith(root + '\\'))
    throw Error('Output must be inside the workspace output directory');
  if (existsSync(output)) throw Error(`Output already exists: ${output}`);
  const projectsSource = resolve(options.projects),
    originalDirectory = resolve(options.originalDirectory);
  const archivesSource = join(dirname(projectsSource), 'archives'),
    imageDirectory = join(originalDirectory, 'img', 'pictures');
  for (const input of [projectsSource, archivesSource, originalDirectory]) {
    if (
      output.startsWith(input + '/') ||
      output.startsWith(input + '\\') ||
      input.startsWith(output + '/') ||
      input.startsWith(output + '\\')
    ) {
      throw Error('Output overlaps an input directory');
    }
  }
  const packageCli: PackageCli = require('../dist/runtime/platform/package-cli.cjs');
  const referenceBindings = EYE_REFERENCE_ROLES.map((id) => ({
    characterId: id,
    bindings: eyeBindings(join(projectsSource, id), id, false),
  }));
  const report: SupplementReport = {
    format: 'desket-character-resource-supplement',
    version: 1,
    sourceProjects: projectsSource,
    sourceArchives: archivesSource,
    imageDirectory,
    referenceBindings,
    packages: [],
  };
  mkdirSync(output, { recursive: true });
  const projectsOutput = join(output, 'projects'),
    archivesOutput = join(output, 'archives');
  mkdirSync(projectsOutput);
  mkdirSync(archivesOutput);
  for (const role of CHARACTER_RESOURCES) {
    const sourceProject = join(projectsSource, role.id),
      sourceProjectFile = join(sourceProject, 'project.json');
    verifyTree(sourceProject);
    const project = JSON.parse(readFileSync(sourceProjectFile, 'utf8'));
    const manifest = project.manifest;
    if (manifest.packageType !== 'character' || manifest.packageId !== `jurodo.${role.id}`)
      throw Error(`Unexpected project identity: ${role.id}`);
    const oldVersion = manifest.version;
    const originalArchive = join(archivesSource, `${manifest.packageId}-${oldVersion}.petpkg`);
    const original = await packageCli.run(['verify', '--archive=' + originalArchive]);
    if (
      original.manifest.packageId !== manifest.packageId ||
      original.manifest.version !== oldVersion ||
      original.manifest.publisherId !== manifest.publisherId
    ) {
      throw Error(`Source archive identity differs: ${role.id}`);
    }
    const checksumFile = originalArchive + '.sha256';
    if (
      existsSync(checksumFile) &&
      readFileSync(checksumFile, 'utf8').trim().split(/\s+/)[0].toLowerCase() !== original.archiveHash
    ) {
      throw Error(`Source archive checksum differs: ${role.id}`);
    }
    const nextVersion = nextPatchVersion(oldVersion);
    const projectDirectory = join(projectsOutput, role.id);
    cpSync(sourceProject, projectDirectory, { recursive: true, errorOnExist: true, force: false });
    const projectFile = join(projectDirectory, 'project.json');
    const payload = join(projectDirectory, 'payload');
    const packFile = join(payload, 'character-pack.json');
    const character = JSON.parse(readFileSync(packFile, 'utf8'));
    if (character.characterId !== manifest.packageId || character.packageVersion !== oldVersion)
      throw Error(`Character identity differs: ${role.id}`);
    if (!character.presentation || typeof character.presentation !== 'object' || !character.presentation.toolbarActions)
      throw Error(`Toolbar actions are absent: ${role.id}`);
    const eyeBindingsForRole = SLEEP_BINDING_ROLES.some((id) => id === role.id)
      ? eyeBindings(projectDirectory, role.id, true)
      : [];
    const toolbarActions = JSON.stringify(character.presentation.toolbarActions);
    const asset = readFileSync(join(imageDirectory, role.source));
    const dimensions = pngDimensions(asset);
    if (dimensions.width !== 88 || dimensions.height !== 88)
      throw Error(`Unexpected badge dimensions for ${role.id}: ${dimensions.width}x${dimensions.height}`);
    const badge = join(payload, 'desktop', 'badge.png');
    const created = !existsSync(badge);
    if (!created && hash(readFileSync(badge)) !== hash(asset))
      throw Error(`Existing badge differs from its original source: ${role.id}`);
    if (created) {
      mkdirSync(dirname(badge), { recursive: true });
      writeFileSync(badge, asset, { flag: 'wx' });
    }
    character.presentation.badge = 'desktop/badge.png';
    character.packageVersion = nextVersion;
    if (JSON.stringify(character.presentation.toolbarActions) !== toolbarActions)
      throw Error(`Toolbar actions changed: ${role.id}`);
    writeJson(packFile, character);
    manifest.version = nextVersion;
    writeJson(projectFile, project);
    writeJson(join(projectDirectory, 'manifest.json'), manifest);
    const checked = await packageCli.run(['check', '--project=' + projectFile]);
    for (const [action, image] of Object.entries(character.presentation.toolbarActions)) {
      if (typeof image !== 'string' || !existsSync(join(payload, image)))
        throw Error(`Referenced toolbar image is missing for ${role.id}: ${action}`);
    }
    const archive = join(archivesOutput, `${manifest.packageId}-${nextVersion}.petpkg`);
    const packed = await packageCli.run(['pack', '--project=' + projectFile, '--output=' + archive]);
    const verified = await packageCli.run(['verify', '--archive=' + archive]);
    if (packed.contentHash !== verified.contentHash || packed.archiveHash !== verified.archiveHash)
      throw Error(`Built archive verification differs: ${role.id}`);
    if (
      readFileSync(archive + '.sha256', 'utf8')
        .trim()
        .split(/\s+/)[0] !== verified.archiveHash
    )
      throw Error(`Built archive checksum differs: ${role.id}`);
    const missingSleep =
      eyeBindingsForRole.length > 0 &&
      checked.content.states.some((state) => state.optionalMissing.includes('eyes-sleep'));
    if (missingSleep) throw Error(`Sleep eyes remain optional-missing after supplementation: ${role.id}`);
    report.packages.push({
      packageId: manifest.packageId,
      oldVersion,
      version: nextVersion,
      archive: relative(output, archive).replaceAll('\\', '/'),
      sourceArchiveHash: original.archiveHash,
      sourceImage: role.source,
      sourceImageSha256: hash(asset),
      sourceImageBytes: asset.length,
      imageDimensions: dimensions,
      badge: 'desktop/badge.png',
      badgeCreated: created,
      toolbarActionsPreserved: true,
      eyeBindings: eyeBindingsForRole,
      optionalMissing: checked.content.states.map((state) => ({
        pose: state.pose,
        outfit: state.outfit,
        optionalMissing: state.optionalMissing,
      })),
      archiveHash: verified.archiveHash,
      contentHash: verified.contentHash,
      checkedContent: checked.content,
    });
  }
  writeJson(join(output, 'sources.json'), {
    format: 'desket-character-resource-sources',
    version: 1,
    images: report.packages.map((item) => ({
      packageId: item.packageId,
      path: join(imageDirectory, item.sourceImage),
      sha256: item.sourceImageSha256,
      bytes: item.sourceImageBytes,
      dimensions: item.imageDimensions,
      target: item.badge,
    })),
  });
  writeJson(join(output, 'report.json'), report);
  return report;
}

if (import.meta.main) {
  const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const argumentsByName = new Map(
    process.argv.slice(2).map((argument) => {
      const separator = argument.indexOf('=');
      if (!argument.startsWith('--') || separator < 0) throw Error(`Expected --name=value argument: ${argument}`);
      return [argument.slice(2, separator), argument.slice(separator + 1)];
    }),
  );
  const projects = argumentsByName.get('source-project-root'),
    originalDirectory = argumentsByName.get('original-directory'),
    output = argumentsByName.get('target');
  if (!projects || !originalDirectory || !output || argumentsByName.size !== 3)
    throw Error(
      'Usage: bun tools/supplement-character-resources.ts --source-project-root=<projects> --original-directory=<original-project> --target=<output>',
    );
  supplementCharacters({ workspace, projects, originalDirectory, output })
    .then((report) =>
      console.log(
        JSON.stringify({
          output,
          packages: report.packages.length,
          supplemented: report.packages.filter((item) => item.badgeCreated).length,
        }),
      ),
    )
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
