// @ts-nocheck — Adapter boundaries are intentionally runtime-oriented.
'use strict';

const crypto = require('node:crypto');

const ADAPTERS = Object.freeze(['onebot-v11', 'qq-official']);
const TARGET_KINDS = Object.freeze(['private', 'group', 'guild', 'dm']);

function text(value, max = 4000) {
  const result = String(value ?? '').trim();
  if (result.length > max) throw Error('机器人配置内容过长');
  return result;
}

function targetKind(value, fallback = 'private') {
  const result = String(value || fallback);
  if (!TARGET_KINDS.includes(result)) throw Error('机器人目标类型无效');
  return result;
}

function adapterId(value) {
  const result = String(value || 'onebot-v11');
  if (!ADAPTERS.includes(result)) throw Error('机器人适配器无效');
  return result;
}

function hash(parts) {
  return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

module.exports = { text, targetKind, adapterId, hash };
