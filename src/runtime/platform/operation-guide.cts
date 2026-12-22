type GuideAction = import('../../shared/contracts/operation-guide').GuideAction;
const { initialGuide, validGuide, changeGuide }: typeof import('../../shared/contracts/operation-guide') = require('./operation-guide-contract.cjs');
const { atomic, readSafe } = require('./settings-files.cjs');
const { createHash } = require('node:crypto');
const path = require('node:path');

// Per local data root, separate from sync, chat records and settings revisions.
const version = 1;
function operate(root: string, input: GuideAction, editor = false) {
  if (editor && !(input.action === 'read' || (input.action === 'dismiss' && input.task === 'editor'))) {
    throw Error('invalid-editor-guide-action');
  }
  const file = path.join(root, 'platform-settings.operation-guide.json');
  const raw = readSafe(root, file);
  const saved = raw === null ? null : JSON.parse(raw);
  if (raw !== null && (!Number.isInteger(saved?.version) || saved.version > version || saved.version < 1 || !validGuide(saved))) {
    throw Error('invalid-guide-preferences');
  }
  const previous = saved ? { home: saved.home, dismissed: saved.dismissed } : initialGuide();
  const next = changeGuide(previous, input);
  if (JSON.stringify(next) !== JSON.stringify(previous)) {
    atomic(root, file, { version, ...next }, createHash('sha256').update(raw ?? '').digest('hex'));
  }
  return next;
}
module.exports = { operate };
