const core = require('./core-substate-catalog.cjs');

function createSubstateCatalog({ pack, composition }) {
  if (!pack || typeof pack.read !== 'function' || typeof pack.catalog !== 'function' || typeof pack.file !== 'function' ||
      !composition || ['resolve', 'appearanceOptions', 'activeSubstate'].some(key => typeof composition[key] !== 'function')) {
    throw new TypeError('子状态目录缺少显式角色服务');
  }
  return core.createSubstateCatalog({
    manifest: pack.read('appearance'), name: pack.manifest?.name,
    profile: pack.manifest?.name ? pack.read('profile') : null,
    assets: pack.catalog().assets, composition,
    fileExists(file) {
      try { pack.file(file); return true; } catch { return false; }
    },
  });
}

module.exports = { createSubstateCatalog };
