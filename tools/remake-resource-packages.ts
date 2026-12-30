import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const semver = require('semver');

type SourceRow = { id: string; actor: string; ja: string; en: string; zhHans: string; zhHant: string };
type SourceIndex = { rows: Map<string, SourceRow>; duplicates: Set<string>; ordered: SourceRow[] };
type PageConditions = {
  switch1?: number;
  switch2?: number;
  variable?: { id: number; value: number };
  selfSwitch?: string;
  item?: number;
  actor?: number;
};
type Branch = {
  kind: 'if' | 'else' | 'choice' | 'cancel';
  command: number;
  parameters: unknown[];
  condition?: unknown[];
};
type MapLocation = {
  file: string;
  event: number;
  eventName?: string;
  page: number;
  command: number;
  indent: number;
  conditions?: PageConditions;
  branches?: Branch[];
};
type MapReferences = Map<string, { count: number; locations: MapLocation[] }>;
export type CandidateReview = {
  id: string;
  actor: string;
  ja: string;
  zhHans: string;
  zhHant: string;
  en: string;
  mapReferences: string[];
  speakerReview: 'pending';
  semanticReview: 'pending';
  branchReview: 'pending';
  sourceReview: 'pending';
  decision: 'pending';
};

export function parseCandidateArchive(text: string): CandidateReview[] {
  const records: CandidateReview[] = [];
  let current: Partial<CandidateReview> | null = null;
  const finish = () => {
    if (!current) return;
    if (!current.id || current.ja === undefined) throw Error('Candidate archive record is incomplete');
    records.push({
      id: current.id,
      actor: current.actor || '',
      ja: current.ja,
      zhHans: current.zhHans || '',
      zhHant: current.zhHant || '',
      en: current.en || '',
      mapReferences: current.mapReferences || [],
      speakerReview: 'pending',
      semanticReview: 'pending',
      branchReview: 'pending',
      sourceReview: 'pending',
      decision: 'pending',
    });
  };
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (line.startsWith('ID: ')) {
      finish();
      current = { id: line.slice(4), mapReferences: [] };
      continue;
    }
    if (!current) continue;
    const field = /^(Actor|JA|简体|繁體|EN): (.*)$/.exec(line);
    if (field) {
      const value = field[2];
      if (field[1] === 'Actor') current.actor = value;
      else if (field[1] === 'JA') current.ja = JSON.parse(value);
      else if (field[1] === '简体') current.zhHans = JSON.parse(value);
      else if (field[1] === '繁體') current.zhHant = JSON.parse(value);
      else current.en = JSON.parse(value);
    } else if (/^  Map\d+\.json /.test(line)) current.mapReferences!.push(line.trim());
  }
  finish();
  return records;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false;
  text = text.replace(/^\uFEFF/, '');
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index++;
      } else if (character === '"') {
        quoted = false;
        closed = true;
      } else field += character;
    } else if (character === '"') {
      if (field || closed) throw Error('Invalid quoted CSV field');
      quoted = true;
    } else if (character === ',' || character === '\n' || character === '\r') {
      row.push(field);
      field = '';
      closed = false;
      if (character !== ',') {
        rows.push(row);
        row = [];
        if (character === '\r' && text[index + 1] === '\n') index++;
      }
    } else {
      if (closed) throw Error('Invalid data after quoted CSV field');
      field += character;
    }
  }
  if (quoted) throw Error('Unclosed CSV field');
  if (field || row.length || closed) rows.push([...row, field]);
  return rows;
}

export function sourceIndex(text: string): SourceIndex {
  const [header, ...records] = parseCsv(text);
  const columns = ['メッセージID', 'キャラ', '日本語', '英語', '簡体', '繁体'].map(
    (name) => header?.indexOf(name) ?? -1,
  );
  if (columns.some((index) => index < 0)) throw Error('Source CSV columns are incomplete');
  const rows = new Map<string, SourceRow>(),
    duplicates = new Set<string>(),
    ordered: SourceRow[] = [];
  for (const record of records) {
    const [id, actor, ja, en, zhHans, zhHant] = columns.map((index) => record[index] || '');
    if (!id) continue;
    const item = { id, actor, ja, en, zhHans, zhHant };
    ordered.push(item);
    if (rows.has(id)) duplicates.add(id);
    else rows.set(id, item);
  }
  for (const id of duplicates) rows.delete(id);
  return { rows, duplicates, ordered };
}

type Evidence = Partial<Pick<SourceRow, 'ja' | 'zhHans' | 'zhHant' | 'en' | 'actor'>> & {
  actorSource?: string;
  sourceIds?: string[];
};

export function resolveEvidence(id: string, entry: Evidence, source: SourceIndex): SourceRow | { reason: string } {
  const ids = entry.sourceIds ?? [id];
  if (!Array.isArray(ids) || !ids.length || ids.some((key, index) => key !== id + '_'.repeat(index))) {
    return { reason: 'invalid-continuation-ids' };
  }
  const rows: SourceRow[] = [];
  for (const key of ids) {
    const part = source.rows.get(key);
    if (!part) return { reason: source.duplicates.has(key) ? 'duplicate-source-id' : 'source-id-missing' };
    if (rows.length && part.actor) return { reason: 'continuation-has-speaker' };
    rows.push(part);
  }
  const row = { ...rows[0] };
  if (rows.length > 1) {
    for (const field of ['ja', 'zhHans', 'zhHant', 'en'] as const) {
      row[field] = rows.every((part) => part[field]) ? rows.map((part) => part[field]).join('\n') : '';
      if (entry[field] && entry[field] !== row[field]) return { reason: 'source-content-differs' };
    }
    if (entry.actor && entry.actor !== row.actor) return { reason: 'source-content-differs' };
  }
  if ((entry.actorSource && entry.actorSource !== row.actor) || (entry.ja && entry.ja !== row.ja)) {
    return { reason: 'source-content-differs' };
  }
  return row;
}

export function supplementEvidence(facts: { evidence?: Record<string, Evidence> } | null, source: SourceIndex) {
  const added: Array<{ id: string; field: string }> = [],
    conflicts: Array<{ id: string; reason: string }> = [];
  for (const [id, value] of Object.entries(facts?.evidence ?? {})) {
    if (!id.startsWith('Message_')) continue;
    const row = resolveEvidence(id, value, source);
    if ('reason' in row) {
      conflicts.push({ id, reason: row.reason });
      continue;
    }
    for (const field of ['en', 'zhHant'] as const) {
      if (!value[field] && row[field]) {
        value[field] = row[field];
        added.push({ id, field });
      }
    }
  }
  return { added, conflicts };
}

export function confirmFactSubjects(profile: any, facts: any, subjects: unknown): boolean {
  if (subjects === undefined) return false;
  if (
    !profile?.identity ||
    typeof profile.identity !== 'object' ||
    Array.isArray(profile.identity) ||
    !Array.isArray(subjects) ||
    !subjects.length ||
    subjects.length > 100 ||
    subjects.some((subject) => typeof subject !== 'string' || !subject || subject.length > 160) ||
    new Set(subjects).size !== subjects.length ||
    !Array.isArray(facts?.facts) ||
    subjects.some((subject) => !facts.facts.some((fact: any) => fact.subject === subject))
  ) {
    throw Error('Confirmed fact subjects are invalid or absent from the character facts');
  }
  const current = profile.identity.subjectIds;
  if (current !== undefined) {
    if (
      !Array.isArray(current) ||
      current.length !== subjects.length ||
      current.some((subject) => !subjects.includes(subject))
    ) {
      throw Error('Confirmed fact subjects conflict with the character profile');
    }
    return false;
  }
  profile.identity.subjectIds = [...subjects];
  return true;
}

export function confirmRelationIdentities(profile: any, relations: unknown): boolean {
  if (relations === undefined) return false;
  if (
    !relations ||
    typeof relations !== 'object' ||
    Array.isArray(relations) ||
    !Array.isArray(profile?.relationships)
  ) {
    throw Error('Confirmed relation identities are invalid');
  }
  const updates: Array<{ relation: any; entityId: string }> = [];
  for (const [id, entityId] of Object.entries(relations)) {
    const matches = profile.relationships.filter((relation: any) => relation?.id === id);
    if (
      matches.length !== 1 ||
      typeof entityId !== 'string' ||
      entityId.length > 160 ||
      !/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/.test(entityId)
    )
      throw Error('Confirmed relation identity is invalid or absent from the character profile');
    const relation = matches[0];
    if (
      (relation.entityId !== undefined && relation.entityId !== entityId) ||
      (relation.characterId !== undefined && relation.characterId !== entityId)
    ) {
      throw Error('Confirmed relation identity conflicts with the character profile');
    }
    if (relation.entityId === undefined) updates.push({ relation, entityId });
  }
  for (const update of updates) update.relation.entityId = update.entityId;
  return updates.length > 0;
}

export function nextPackageVersion(version: string, increments: unknown = 1): string {
  if (typeof increments !== 'number' || !Number.isSafeInteger(increments) || increments < 1 || increments > 100) {
    throw Error('Package version increment must be an integer from 1 to 100');
  }
  let current = version;
  for (let index = 0; index < increments; index++) {
    const next = semver.inc(current, 'patch');
    if (!next) throw Error('Package version cannot be advanced');
    current = next;
  }
  return current;
}

export function uniqueSourceTexts(source: SourceIndex): Map<string, string> {
  const seen = new Map<string, string | null>();
  for (const row of source.ordered) {
    if (!row.ja) continue;
    if (seen.has(row.ja)) seen.set(row.ja, null);
    else seen.set(row.ja, source.rows.get(row.id) === row ? row.id : null);
  }
  return new Map([...seen].filter((entry): entry is [string, string] => entry[1] !== null));
}

function pageConditions(value: any): PageConditions | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const result: PageConditions = {};
  for (const [flag, field, key] of [
    ['switch1Valid', 'switch1Id', 'switch1'],
    ['switch2Valid', 'switch2Id', 'switch2'],
    ['itemValid', 'itemId', 'item'],
    ['actorValid', 'actorId', 'actor'],
  ] as const) {
    if (value[flag] === true && Number.isSafeInteger(value[field])) result[key] = value[field];
  }
  if (value.variableValid === true && Number.isSafeInteger(value.variableId) && Number.isFinite(value.variableValue)) {
    result.variable = { id: value.variableId, value: value.variableValue };
  }
  if (value.selfSwitchValid === true && typeof value.selfSwitchCh === 'string' && value.selfSwitchCh.length <= 8) {
    result.selfSwitch = value.selfSwitchCh;
  }
  return Object.keys(result).length ? result : undefined;
}

function branchParameters(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 12)
    .map((item) =>
      typeof item === 'string'
        ? item.slice(0, 512)
        : (typeof item === 'number' && Number.isFinite(item)) || typeof item === 'boolean' || item === null
          ? item
          : null,
    );
}

export function matchMapDialogue(file: string, map: any, texts: Map<string, string>, references: MapReferences) {
  if (!Array.isArray(map?.events)) throw Error('Invalid game map events');
  for (const event of map.events) {
    if (!event) continue;
    if (!Number.isSafeInteger(event.id) || !Array.isArray(event.pages)) throw Error('Invalid game map event');
    for (const [pageIndex, page] of event.pages.entries()) {
      if (!Array.isArray(page.list)) throw Error('Invalid game map page');
      const conditions = pageConditions(page.conditions),
        branches = new Map<number, Branch>();
      for (const [commandIndex, command] of page.list.entries()) {
        const indent = Number.isSafeInteger(command?.indent) && command.indent >= 0 ? command.indent : 0;
        for (const depth of branches.keys()) if (depth > indent) branches.delete(depth);
        if (command?.code === 111) {
          branches.set(indent, {
            kind: 'if',
            command: commandIndex + 1,
            parameters: branchParameters(command.parameters),
          });
        } else if (command?.code === 411) {
          const previous = branches.get(indent);
          branches.set(indent, {
            kind: 'else',
            command: commandIndex + 1,
            parameters: [],
            ...(previous?.kind === 'if' ? { condition: previous.parameters } : {}),
          });
        } else if (command?.code === 402 || command?.code === 403) {
          branches.set(indent, {
            kind: command.code === 402 ? 'choice' : 'cancel',
            command: commandIndex + 1,
            parameters: branchParameters(command.parameters),
          });
        } else if (command?.code === 412 || command?.code === 404) {
          branches.delete(indent);
        } else {
          branches.delete(indent);
        }
        const parameters = command?.parameters;
        if (command?.code !== 122 || !Array.isArray(parameters) || parameters[3] !== 4) continue;
        const expression = parameters[4];
        if (typeof expression !== 'string' || !expression.startsWith('`') || !expression.endsWith('`')) continue;
        const literal = expression.slice(1, -1);
        if (literal.includes('\\') || literal.includes('${') || literal.includes('`')) continue;
        const id = texts.get(literal);
        if (!id) continue;
        const entry = references.get(id) || { count: 0, locations: [] };
        entry.count++;
        const activeBranches = [...branches]
          .filter(([depth]) => depth < indent)
          .map(([, branch]) => branch)
          .slice(0, 8);
        if (entry.locations.length < 5)
          entry.locations.push({
            file,
            event: event.id,
            ...(typeof event.name === 'string' && event.name ? { eventName: event.name.slice(0, 200) } : {}),
            page: pageIndex + 1,
            command: commandIndex + 1,
            indent,
            ...(conditions ? { conditions } : {}),
            ...(activeBranches.length ? { branches: activeBranches } : {}),
          });
        references.set(id, entry);
      }
    }
  }
}

function indexGameMaps(directory: string, source: SourceIndex) {
  const texts = uniqueSourceTexts(source),
    references: MapReferences = new Map();
  const maps: Array<{ file: string; sha256: string }> = [];
  for (const file of readdirSync(directory)
    .filter((name) => /^Map\d{3}\.json$/.test(name))
    .sort()) {
    const target = join(directory, file),
      stat = lstatSync(target);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
      throw Error('Game map source is not a regular file');
    const bytes = readFileSync(target);
    const map = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
    matchMapDialogue(file, map, texts, references);
    maps.push({ file, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  if (!maps.length) throw Error('No game maps found');
  return { maps, references };
}

function collectSourceIds(value: any, result = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const entry of value) collectSourceIds(entry, result);
  else if (value && typeof value === 'object') {
    if (Array.isArray(value.sourceIds)) for (const id of value.sourceIds) if (typeof id === 'string') result.add(id);
    for (const entry of Object.values(value)) collectSourceIds(entry, result);
  }
  return result;
}

function within(parent: string, child: string): boolean {
  const location = relative(parent, child);
  return (
    location !== '' &&
    location !== '..' &&
    !location.startsWith('..' + require('node:path').sep) &&
    !isAbsolute(location)
  );
}

function verifyTree(root: string): void {
  if (lstatSync(root).isSymbolicLink()) throw Error('Project source contains a link');
  for (const item of readdirSync(root, { withFileTypes: true })) {
    const file = join(root, item.name),
      stat = lstatSync(file);
    if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink !== 1)) throw Error('Project source contains a link');
    if (stat.isDirectory()) verifyTree(file);
    else if (!stat.isFile()) throw Error('Unsupported project source entry');
  }
}

function writeJson(file: string, value: unknown): void {
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function archiveCandidates(
  payload: string,
  character: any,
  rows: SourceRow[],
  sourceHash: string,
  references: MapReferences,
) {
  if (!rows.length) return { count: 0, located: 0 };
  const entry = character.entrypoints.archive || 'archive-index.json';
  const indexFile = join(payload, entry);
  if (!character.entrypoints.archive && existsSync(indexFile)) throw Error('Archive index already exists');
  const index = character.entrypoints.archive ? JSON.parse(readFileSync(indexFile, 'utf8')) : { version: 1, files: [] };
  if (index.version !== 1 || !Array.isArray(index.files)) throw Error('Invalid archive index');
  const folder = join(payload, 'archive', 'docs');
  mkdirSync(folder, { recursive: true });
  for (let offset = 0; offset < rows.length; offset += 250) {
    const number = String(offset / 250 + 1).padStart(3, '0');
    const id = 'source-candidates-' + number,
      name = 'source-candidates-' + number + '.txt';
    if (index.files.some((item: any) => item.id === id) || existsSync(join(folder, name)))
      throw Error('Candidate archive already exists');
    const lines = [
      `${character.name}：原作来源候选 ${number}`,
      `来源：Message.csv；SHA-256：${sourceHash}`,
      '下列记录按原始消息 ID 收集。剧情条件与上下文有待逐条核对；角色行为和事实继续沿用原包的已确认设定。',
      '',
    ];
    for (const row of rows.slice(offset, offset + 250)) {
      lines.push(
        `ID: ${row.id}`,
        `Actor: ${row.actor}`,
        `JA: ${JSON.stringify(row.ja)}`,
        `简体: ${JSON.stringify(row.zhHans)}`,
        `繁體: ${JSON.stringify(row.zhHant)}`,
        `EN: ${JSON.stringify(row.en)}`,
      );
      const match = references.get(row.id);
      if (match) {
        lines.push(`地图原文候选：${match.count} 处；剧情分支与说话人仍待核对。`);
        for (const location of match.locations)
          lines.push(
            `  ${location.file} event=${location.event} page=${location.page} command=${location.command} indent=${location.indent}` +
              (location.eventName ? ` eventName=${JSON.stringify(location.eventName)}` : '') +
              (location.conditions ? ` pageConditions=${JSON.stringify(location.conditions)}` : '') +
              (location.branches ? ` branchCommands=${JSON.stringify(location.branches)}` : ''),
          );
      }
      lines.push('');
    }
    const bytes = Buffer.from(lines.join('\n'), 'utf8');
    if (bytes.length > 2 * 1024 * 1024) throw Error('Candidate archive exceeds the reader limit');
    writeFileSync(join(folder, name), bytes, { flag: 'wx' });
    index.files.push({
      id,
      title: `原作来源候选 ${number}`,
      group: '来源待核实',
      relative: 'docs/' + name,
      file: 'archive/docs/' + name,
    });
  }
  character.entrypoints.archive = entry;
  writeJson(indexFile, index);
  return { count: rows.length, located: rows.filter((row) => references.has(row.id)).length };
}

async function main() {
  const packageCli = require('../dist/runtime/platform/package-cli.cjs');
  const configFile = process.argv[2];
  if (!configFile) throw Error('Provide a remake configuration JSON');
  const config = JSON.parse(readFileSync(resolve(configFile), 'utf8'));
  const confirmedSubjects = config.subjects ?? {};
  const confirmedRelations = config.relations ?? {};
  if (
    !confirmedSubjects ||
    typeof confirmedSubjects !== 'object' ||
    Array.isArray(confirmedSubjects) ||
    Object.keys(confirmedSubjects).some((id) => !Object.hasOwn(config.actors || {}, id))
  )
    throw Error('Confirmed fact subject package is unknown');
  if (
    !confirmedRelations ||
    typeof confirmedRelations !== 'object' ||
    Array.isArray(confirmedRelations) ||
    Object.keys(confirmedRelations).some((id) => !Object.hasOwn(config.actors || {}, id))
  )
    throw Error('Confirmed relation package is unknown');
  const workspace = resolve(import.meta.dirname, '..'),
    outputRoot = realpathSync(config.outputRoot ?? join(workspace, 'output'));
  if (!lstatSync(outputRoot).isDirectory()) throw Error('Output root must be a directory');
  const sourceProjects = realpathSync(config.projects),
    sourceArchives = realpathSync(config.archives),
    csv = realpathSync(config.csv);
  const gameData = config.gameData ? realpathSync(config.gameData) : null;
  const requested = resolve(config.output),
    destination = join(realpathSync(dirname(requested)), basename(requested));
  if (!within(outputRoot, destination) || existsSync(destination))
    throw Error('Choose a new directory inside the selected output root');
  if (
    within(sourceProjects, destination) ||
    within(destination, sourceProjects) ||
    within(sourceArchives, destination) ||
    within(destination, sourceArchives) ||
    within(destination, csv) ||
    (gameData && (within(gameData, destination) || within(destination, gameData)))
  )
    throw Error('Output overlaps an input');
  const sourceBytes = readFileSync(csv),
    sourceHash = createHash('sha256').update(sourceBytes).digest('hex');
  const source = sourceIndex(sourceBytes.toString('utf8'));
  const mapIndex = gameData ? indexGameMaps(gameData, source) : { maps: [], references: new Map() };
  const projectNames = readdirSync(sourceProjects, { withFileTypes: true })
    .filter((item) => item.isDirectory())
    .map((item) => item.name)
    .sort();
  if (projectNames.length !== Object.keys(config.actors || {}).length + 1)
    throw Error('Project and actor counts differ');
  for (const name of projectNames) verifyTree(join(sourceProjects, name));
  mkdirSync(destination);
  const projects = join(destination, 'projects'),
    archives = join(destination, 'archives');
  mkdirSync(projects);
  mkdirSync(archives);
  const report: any = {
    format: 'desket-resource-remake-report',
    version: 1,
    source: {
      csv,
      sha256: sourceHash,
      duplicateIds: [...source.duplicates],
      ...(gameData ? { gameData, maps: mapIndex.maps } : {}),
    },
    packages: [],
  };
  const roles = new Map<string, string>(),
    collections: any[] = [];
  for (const name of projectNames) {
    const original = join(sourceProjects, name),
      projectDir = join(projects, name);
    cpSync(original, projectDir, { recursive: true, errorOnExist: true, force: false });
    const projectFile = join(projectDir, 'project.json'),
      project = JSON.parse(readFileSync(projectFile, 'utf8'));
    const oldVersion = project.manifest.version,
      nextVersion = nextPackageVersion(oldVersion, config.versionIncrements);
    const originalArchive = join(sourceArchives, `${project.manifest.packageId}-${oldVersion}.petpkg`);
    if (!lstatSync(originalArchive).isFile()) throw Error('Source archive is not a regular file');
    const originalVerified = await packageCli.run(['verify', '--archive=' + originalArchive]);
    if (
      originalVerified.manifest.packageId !== project.manifest.packageId ||
      originalVerified.manifest.version !== oldVersion ||
      originalVerified.manifest.publisherId !== project.manifest.publisherId
    )
      throw Error('Source archive identity differs from its project');
    const checksumFile = originalArchive + '.sha256';
    if (
      existsSync(checksumFile) &&
      readFileSync(checksumFile, 'utf8').trim().split(/\s+/)[0].toLowerCase() !== originalVerified.archiveHash
    )
      throw Error('Source archive checksum differs');
    project.manifest.version = nextVersion;
    const payload = join(projectDir, 'payload');
    let added: any[] = [],
      conflicts: any[] = [],
      candidateCount = 0,
      locatedCandidates = 0,
      subjects: string[] = [];
    let relations: Record<string, string> = {};
    if (project.manifest.packageType === 'character') {
      const characterFile = join(payload, 'character-pack.json'),
        character = JSON.parse(readFileSync(characterFile, 'utf8'));
      const actor = config.actors[project.manifest.packageId];
      if (!actor || character.characterId !== project.manifest.packageId || character.packageVersion !== oldVersion)
        throw Error('Character identity differs from its source');
      character.packageVersion = nextVersion;
      const profileFile = join(payload, character.entrypoints.profile),
        profile = JSON.parse(readFileSync(profileFile, 'utf8'));
      const factsFile = character.entrypoints.facts ? join(payload, character.entrypoints.facts) : null;
      const facts = factsFile ? JSON.parse(readFileSync(factsFile, 'utf8')) : null;
      const subjectsChanged = confirmFactSubjects(profile, facts, confirmedSubjects[character.characterId]);
      const relationsChanged = confirmRelationIdentities(profile, confirmedRelations[character.characterId]);
      if (subjectsChanged || relationsChanged) writeJson(profileFile, profile);
      if (confirmedSubjects[character.characterId]) subjects = [...confirmedSubjects[character.characterId]];
      if (confirmedRelations[character.characterId]) relations = { ...confirmedRelations[character.characterId] };
      if (factsFile) {
        ({ added, conflicts } = supplementEvidence(facts, source));
        if (added.length) writeJson(factsFile, facts);
      }
      const ids = collectSourceIds([profile, facts]);
      const cited = [...ids].flatMap((id) => (source.rows.has(id) ? [source.rows.get(id)!] : []));
      const actorRows = source.ordered.filter(
        (row) => row.actor === actor && source.rows.get(row.id) === row && (row.ja || row.zhHans),
      );
      const candidates = [...new Map([...cited, ...actorRows].map((row) => [row.id, row])).values()];
      const archive = archiveCandidates(payload, character, candidates, sourceHash, mapIndex.references);
      candidateCount = archive.count;
      locatedCandidates = archive.located;
      roles.set(character.characterId, character.presentation.collectionId);
      writeJson(characterFile, character);
    } else if (project.manifest.packageType !== 'collection') throw Error('Unexpected source package type');
    writeJson(projectFile, project);
    writeJson(join(projectDir, 'manifest.json'), project.manifest);
    const checked = await packageCli.run(['check', '--project=' + projectFile]);
    if (project.manifest.packageType === 'collection') collections.push(checked.content);
    const archive = join(archives, `${project.manifest.packageId}-${nextVersion}.petpkg`);
    const packed = await packageCli.run(['pack', '--project=' + projectFile, '--output=' + archive]);
    const verified = await packageCli.run(['verify', '--archive=' + archive]);
    if (packed.contentHash !== verified.contentHash || packed.archiveHash !== verified.archiveHash)
      throw Error('Packed archive verification differs');
    if (
      readFileSync(archive + '.sha256', 'utf8')
        .trim()
        .split(/\s+/)[0] !== verified.archiveHash
    )
      throw Error('Output archive checksum differs');
    report.packages.push({
      packageId: project.manifest.packageId,
      publisherId: project.manifest.publisherId,
      sourceArchive: originalArchive,
      sourceArchiveHash: originalVerified.archiveHash,
      sourceContentHash: originalVerified.contentHash,
      oldVersion,
      version: nextVersion,
      archive: relative(destination, archive).replaceAll('\\', '/'),
      archiveHash: verified.archiveHash,
      contentHash: verified.contentHash,
      candidateCount,
      locatedCandidates,
      confirmedSubjects: subjects,
      confirmedRelations: relations,
      addedTranslations: added,
      conflicts,
      content: checked.content,
    });
  }
  if (
    collections.length !== 1 ||
    collections[0].members.length !== roles.size ||
    collections[0].members.some((id: string) => roles.get(id) !== collections[0].collectionId)
  ) {
    throw Error('Collection members and role identities differ');
  }
  report.collection = collections[0];
  writeJson(join(destination, 'report.json'), report);
  console.log(
    JSON.stringify({
      output: destination,
      packages: report.packages.length,
      candidates: report.packages.reduce((sum: number, item: any) => sum + item.candidateCount, 0),
      sourceHash,
    }),
  );
}

if (import.meta.main)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
