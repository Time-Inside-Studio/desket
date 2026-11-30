'use strict';

const {existsSync} = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

function dialogueArt(root) {
  if (!root) return null;
  const folder = path.join(root, '05_界面与系统', '游戏界面');
  const frame = path.join(folder, 'System_message_window_fence.png');
  const nameplate = path.join(folder, 'System_message_name_fence.png');
  return existsSync(frame) && existsSync(nameplate) ? {
    frame:pathToFileURL(frame).href, nameplate:pathToFileURL(nameplate).href,
  } : null;
}

module.exports = {dialogueArt};
