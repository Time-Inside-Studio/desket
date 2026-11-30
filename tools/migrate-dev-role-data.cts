// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const Files = require('../dist/runtime/platform/update-files.cjs');
const Backup = require('../dist/runtime/data-backup.cjs');
const { storageRoot } = require('../dist/runtime/character-pack.cjs');
const { acquire } = require('../dist/runtime/platform/profile-writer.cjs');

function migrate(source, targetProfile, characterId) {
  assert.ok(path.isAbsolute(source) && path.isAbsolute(targetProfile), '需要两个绝对目录');
  source = Files.safe(source, { directory: true });
  targetProfile = Files.safe(targetProfile, { directory: true });
  assert.ok(!Files.overlap(source, targetProfile), '源资料与目标资料须位于不同目录');
  const target = Files.safe(storageRoot(targetProfile, characterId), { missing: true, directory: true });
  assert.ok(!fs.existsSync(target), '请选择尚未创建该角色资料的新目录');
  const sourceLease = acquire(source);
  let targetLease;
  let staged;
  try {
    targetLease = acquire(targetProfile);
    const listed = Backup.inventory(source).files.filter((row) => row.path !== 'profile-settings.json');
    assert.ok(listed.length, '源目录中没有可迁移的角色文件');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    staged = fs.mkdtempSync(path.join(path.dirname(target), 'role-migration-'));
    const checks = [];
    const digest = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    for (const row of listed) {
      const relative = row.path;
      const original = Files.safe(path.join(source, relative));
      const copied = path.join(staged, relative);
      fs.mkdirSync(path.dirname(copied), { recursive: true });
      const expected = digest(original);
      fs.copyFileSync(original, copied, fs.constants.COPYFILE_EXCL);
      assert.equal(digest(copied), expected, '迁移副本摘要不一致');
      checks.push([original, expected]);
    }
    for (const [original, expected] of checks) assert.equal(digest(original), expected, '迁移期间源文件发生变化');
    assert.ok(!fs.existsSync(target), '目标角色资料已创建');
    fs.renameSync(staged, target);
    staged = null;
    return { files: listed.length, characterId };
  } finally {
    try {
      if (staged) {
        const resolved = fs.realpathSync(staged);
        assert.equal(path.dirname(resolved).toLowerCase(), fs.realpathSync(path.dirname(target)).toLowerCase());
        assert.ok(path.basename(resolved).startsWith('role-migration-'));
        fs.rmSync(resolved, { recursive: true, force: true });
      }
    } finally {
      targetLease?.close();
      sourceLease.close();
    }
  }
}

module.exports = { migrate };
if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    assert.equal(args.length, 3, '用法：bun tools/migrate-dev-role-data.cts <旧角色资料目录> <新 Desket 用户资料目录> <角色 ID>');
    console.log(JSON.stringify(migrate(...args)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
