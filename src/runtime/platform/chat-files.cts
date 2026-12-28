const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { chatFileLimits } = require('../core-session-store.cjs');

// Only this projection may cross into a file or the PNG renderer.
function visible(row) {
  if (
    !['user', 'assistant'].includes(row.role) ||
    row.channel === 'qq' ||
    row.kind === 'event' ||
    row.incomplete ||
    row.localMemory ||
    typeof row.text !== 'string' ||
    !row.text.trim()
  )
    return [];
  return [{ role: row.role, time: row.time, text: row.text }];
}

function* batches(store, id) {
  let after = 0;
  while (true) {
    const batch = store.exportBatch(id, after);
    if (!batch.length) return;
    after = batch.at(-1).position;
    const rows = batch.flatMap((item) => visible(JSON.parse(item.payload_json)));
    if (rows.length) yield rows;
  }
}

function archive(store, characterId) {
  const sessions = [];
  let size = 0,
    count = 0;
  for (const { id, title } of store.list().sessions) {
    const messages = [];
    for (const batch of batches(store, id)) {
      size += Buffer.byteLength(JSON.stringify(batch));
      count += batch.length;
      if (
        size > chatFileLimits.bytes ||
        count > chatFileLimits.messages ||
        batch.some((row) => row.text.length > chatFileLimits.text)
      ) {
        throw Error('chat-file-limit');
      }
      messages.push(...batch);
    }
    if (messages.length) sessions.push({ title, messages });
  }
  const data = JSON.stringify({ format: 'desket.chat', version: 1, characterId, sessions });
  if (!count || Buffer.byteLength(data) > chatFileLimits.bytes) throw Error('chat-file-size');
  return data;
}

function createChatFiles({ dialog, userData, manifest, store, text, revision, changed }) {
  let pending;
  const external = (file) => {
    const root = fs.realpathSync(userData).toLowerCase();
    const dir = fs.realpathSync(path.dirname(file));
    const target = path.join(dir, path.basename(file));
    if (
      target.toLowerCase() === root ||
      target.toLowerCase().startsWith(root + path.sep) ||
      (fs.existsSync(target) && !fs.lstatSync(target).isFile())
    )
      throw Error('chat-file-path');
    return target;
  };
  return async function files(parent, input, valid) {
    const { action, id } = input;
    const check = () => {
      if (!valid() || id !== store().active().id) throw Error('chat-file-stale');
    };
    check();
    if (['read', 'write', 'finish'].includes(action)) {
      const job = pending;
      if (
        !job ||
        job.token !== input.token ||
        job.parent !== parent ||
        job.id !== id ||
        !job.valid() ||
        job.revision !== revision()
      )
        throw Error('chat-file-stale');
      if (action === 'finish') {
        pending = undefined;
        return { ok: true };
      }
      if (action === 'read') return { rows: job.iterator.next().value ?? [] };
      // Only numbered PNGs under the folder chosen by this window. Never take a path from IPC.
      if (typeof input.png !== 'string' || input.png.length > 16 * 1024 * 1024 || !input.png.startsWith('iVBORw0KGgo'))
        throw Error('chat-file-png');
      const name = 'chat-' + String(++job.page).padStart(4, '0') + '.png';
      if (fs.realpathSync(job.dir) !== job.dir) throw Error('chat-file-path');
      fs.writeFileSync(path.join(job.dir, name), Buffer.from(input.png, 'base64'), { flag: 'wx' });
      return { ok: true };
    }
    pending = undefined;
    if (action === 'import') {
      const file = await dialog.showOpenDialog(parent, {
        properties: ['openFile'],
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (file.canceled) return { cancelled: true };
      check();
      const source = file.filePaths[0];
      const stat = fs.statSync(source);
      if (!stat.isFile() || stat.size > chatFileLimits.bytes) throw Error('chat-file-size');
      const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(source)));
      if (
        value?.format !== 'desket.chat' ||
        value.version !== 1 ||
        value.characterId !== manifest.characterId ||
        !Array.isArray(value.sessions) ||
        !value.sessions.length
      )
        throw Error('chat-file-invalid');
      const confirm = await dialog.showMessageBox(parent, {
        message: text(($) => $['native-chat-file-import'], { count: value.sessions.length }),
        buttons: [text(($) => $['native-cancel']), text(($) => $['native-import'])],
        cancelId: 0,
        defaultId: 0,
      });
      if (confirm.response !== 1) return { cancelled: true };
      check();
      store().importChats(value, manifest.characterId);
      changed();
      return { ok: true };
    }
    if (action === 'png') {
      const folder = await dialog.showOpenDialog(parent, { properties: ['openDirectory', 'createDirectory'] });
      if (folder.canceled) return { cancelled: true };
      check();
      const iterator = batches(store(), id);
      const rows = iterator.next().value;
      if (!rows) throw Error('chat-file-empty');
      const dir = fs.mkdtempSync(external(path.join(folder.filePaths[0], 'desket-chat-')));
      const token = randomUUID();
      pending = { parent, id, token, iterator, dir, page: 0, revision: revision(), valid };
      return { token, rows };
    }
    if (!['txt', 'json'].includes(action)) throw Error('chat-file-invalid');
    const selected = await dialog.showSaveDialog(parent, {
      defaultPath: 'desket-chat.' + action,
      filters: [{ name: action.toUpperCase(), extensions: [action] }],
    });
    if (selected.canceled) return { cancelled: true };
    check();
    const target = external(selected.filePath);
    if (path.extname(target).toLowerCase() !== '.' + action) throw Error('chat-file-path');
    const temporary = target + '.' + randomUUID() + '.tmp';
    try {
      if (action === 'json')
        fs.writeFileSync(temporary, archive(store(), manifest.characterId), { flag: 'wx', mode: 0o600 });
      else {
        const fd = fs.openSync(temporary, 'wx', 0o600);
        try {
          let written = false;
          const user = text(($) => $['native-chat-file-me']);
          for (const rows of batches(store(), id)) {
            fs.writeFileSync(
              fd,
              rows
                .map((row) => {
                  const speaker = row.role === 'user' ? user : manifest.name;
                  return (
                    '[' +
                    new Date(row.time).toLocaleString() +
                    '] ' +
                    speaker +
                    '\n' +
                    row.text.replace(/\r\n?/g, '\n') +
                    '\n\n'
                  );
                })
                .join(''),
            );
            written = true;
          }
          if (!written) throw Error('chat-file-empty');
        } finally {
          fs.closeSync(fd);
        }
      }
      fs.renameSync(temporary, target);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
    return { ok: true };
  };
}

module.exports = { createChatFiles };
