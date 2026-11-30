'use strict';

const fs = require('node:fs');
const path = require('node:path');

const originalVoices = Object.freeze({
  bunji:'Voice_bunji', tojiro:'Voice_tojirou', kumade:'Voice_kumade',
  kitanomon:'Voice_kitanomon', sasakichi:'Voice_sasakichi',
  yukinojou:'Voice_yukinojou', shishidou:'Voice_shishidou', buchi:'Voice_buchi',
});

function originalAudio(gameRoot, sources) {
  let key;
  return Object.fromEntries(Object.entries(sources).map(([id, name]) => {
    try {
      const bytes = fs.readFileSync(path.join(gameRoot, 'audio', 'se', `${name}.ogg_`));
      const wrapped = bytes.subarray(0, 5).toString() === 'RPGMV';
      const ogg = wrapped ? bytes.subarray(16) : bytes;
      if (wrapped) {
        key ??= Buffer.from(JSON.parse(fs.readFileSync(path.join(gameRoot, 'data', 'System.json'), 'utf8')).encryptionKey || '', 'hex');
        if (key.length !== 16 || ogg.length < 16) throw Error('原作音效头无效');
        for (let index = 0; index < 16; index++) ogg[index] ^= key[index];
      }
      if (ogg.subarray(0, 4).toString() !== 'OggS') throw Error('原作音效不是 Ogg');
      return [id, `data:audio/ogg;base64,${ogg.toString('base64')}`];
    } catch {
      throw Error(`无法读取原作拟声 ${name}，请检查本机游戏目录（JURODO_GAME_ROOT）。`);
    }
  }));
}

function localStageVoices(gameRoot, roles) {
  if (!gameRoot) return {};
  const entries = roles.flatMap(({characterId}) => {
    const prefix = 'example-work.';
    const key = characterId.slice(prefix.length);
    return characterId.startsWith(prefix) && Object.hasOwn(originalVoices, key) ? [[characterId, originalVoices[key]]] : [];
  });
  return originalAudio(gameRoot, Object.fromEntries(entries));
}

module.exports = {originalAudio, originalVoices, localStageVoices};
