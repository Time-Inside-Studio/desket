type BackupGroup = import('../../shared/contracts/character-backup').CharacterBackupGroup;
type BackupArchive = { files: unknown[] };
type Selector = (catalog: Record<string, string>) => string;
type BackupWindow = { webContents: unknown; isDestroyed(): boolean };
type BackupService = {
  inventory(root: string): unknown;
  create(root: string, groups: BackupGroup[], options: { characterId: string }): Buffer;
  inspect(bytes: Buffer): BackupArchive;
  assertCharacter(archive: BackupArchive, characterId: string): void;
  preview(root: string, archive: BackupArchive): Record<string, unknown>;
  stage(root: string, archive: BackupArchive, groups: BackupGroup[]): unknown;
};
type BackupLease = { active: boolean };
type BackupControllerOptions = {
  handle(name: string, handler: (event: { sender: unknown }, command?: unknown, input?: unknown) => unknown): void;
  panel(): BackupWindow | undefined;
  root: string;
  documents: string;
  characterId: string;
  characterName: string;
  displayName(): string;
  busy(): boolean;
  save(groups: BackupGroup[]): Promise<unknown>;
  dialog: {
    showSaveDialog(owner: BackupWindow, options: Record<string, unknown>): Promise<{ canceled: boolean; filePath?: string }>;
    showOpenDialog(owner: BackupWindow, options: Record<string, unknown>): Promise<{ canceled: boolean; filePaths: string[] }>;
  };
  translate(selector: Selector, values?: Record<string, string>): string;
  backup: BackupService;
  lease: BackupLease;
};

const backupPath: typeof import('node:path') = require('node:path');
const backupFs: typeof import('node:fs') = require('node:fs');
const { randomUUID: backupToken }: typeof import('node:crypto') = require('node:crypto');
const backupContract: typeof import('../../shared/contracts/character-backup') = require('./character-backup-contract.cjs');

function createCharacterBackupLease(): BackupLease { return { active: false }; }

function registerCharacterBackup(options: BackupControllerOptions) {
  const { handle, panel, root, documents, characterId, characterName, displayName, busy, save, dialog, translate, backup, lease } = options;
  let preview: { token: string; archive: BackupArchive } | null = null;
  const error = (message: string, code?: string) => ({ error: message, ...(code ? { code } : {}) });
  const active = (owner: BackupWindow) => panel() === owner && !owner.isDestroyed();
  const recheck = (owner: BackupWindow) => {
    if (!active(owner)) throw Error(translate($ => $['native-invalid-request-source']));
    if (busy()) throw Error(translate($ => $['native-backup-busy']));
  };
  handle('data:run', async (event, command, input) => {
    const owner = panel();
    if (!owner || !active(owner) || event.sender !== owner.webContents) return error(translate($ => $['native-invalid-request-source']));
    if (!backupContract.isCharacterBackupRequest(command, input)) return error(translate($ => $['native-invalid-backup-request']), 'backup-invalid-request');
    if (lease.active) return error(translate($ => $['native-backup-busy']), 'backup-busy');
    const request = input as { groups?: BackupGroup[]; token?: string } | null | undefined;
    const groups = request?.groups ?? [];
    lease.active = true;
    try {
      if (command === 'inventory') return backup.inventory(root);
      recheck(owner);
      if (command === 'export') {
        if (!groups.length) return error(translate($ => $['native-backup-select-group']), 'backup-empty-selection');
        await save(groups);
        recheck(owner);
        const selected = await dialog.showSaveDialog(owner, {
          title: translate($ => $['native-export-name-data'], { name: displayName() }),
          defaultPath: backupPath.join(documents, characterName + '资料-' + new Date().toISOString().slice(0, 10) + '.bunji-backup'),
          filters: [{ name: translate($ => $['native-companion-data-backup']), extensions: ['bunji-backup'] }],
        });
        if (selected.canceled) return { cancelled: true };
        recheck(owner);
        if (!selected.filePath) throw Error(translate($ => $['native-invalid-backup-request']));
        const target = backupPath.resolve(selected.filePath), relative = backupPath.relative(backupPath.resolve(root), target);
        if (!relative || relative !== '..' && !relative.startsWith('..' + backupPath.sep) && !backupPath.isAbsolute(relative)) {
          throw Error(translate($ => $['native-backup-outside-profile']));
        }
        backupFs.writeFileSync(target, backup.create(root, groups, { characterId }));
        return { ok: true };
      }
      if (command === 'preview') {
        preview = null;
        const selected = await dialog.showOpenDialog(owner, {
          title: translate($ => $['native-choose-backup-name'], { name: displayName() }), properties: ['openFile'],
          filters: [{ name: translate($ => $['native-companion-data-backup']), extensions: ['bunji-backup'] }],
        });
        if (selected.canceled) return { cancelled: true };
        recheck(owner);
        const file = selected.filePaths[0];
        if (!file || backupFs.statSync(file).size > 128 * 1024 * 1024) throw Error(translate($ => $['native-backup-file-invalid']));
        const archive = backup.inspect(backupFs.readFileSync(file));
        backup.assertCharacter(archive, characterId);
        const result = backup.preview(root, archive), token = backupToken();
        preview = { token, archive };
        return { ...result, token };
      }
      if (command === 'restore') {
        if (!preview || request?.token !== preview.token) return error(translate($ => $['native-backup-preview-required']), 'backup-preview-required');
        backup.assertCharacter(preview.archive, characterId);
        const result = backup.stage(root, preview.archive, groups);
        preview = null;
        return result;
      }
      return error(translate($ => $['native-invalid-backup-request']), 'backup-invalid-request');
    } catch (cause) {
      return error(cause instanceof Error ? cause.message : translate($ => $['native-invalid-backup-request']));
    } finally { lease.active = false; }
  });
}

module.exports = { createCharacterBackupLease, registerCharacterBackup };
