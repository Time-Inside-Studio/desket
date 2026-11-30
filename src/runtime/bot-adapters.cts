// @ts-nocheck — Adapter registry and data migration helpers.
'use strict';

const { adapterId } = require('./bot-adapter.cjs');
const { OneBotV11Adapter } = require('./onebot-v11-adapter.cjs');
const { QQOfficialAdapter } = require('./qq-official-adapter.cjs');

function create(id, options) {
  switch (adapterId(id)) {
    case 'qq-official':
      return new QQOfficialAdapter(options);
    default:
      return new OneBotV11Adapter(options);
  }
}

function validateConfig(config, old = config) {
  const adapter = create(config?.adapter || old.adapter || 'onebot-v11');
  return adapter.config(config, old);
}

module.exports = { create, validateConfig };
