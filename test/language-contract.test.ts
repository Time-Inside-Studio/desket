import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { APP_LANGUAGES, DEFAULT_LANGUAGE, LANGUAGE_CHANNELS, isAppLanguage } from '../src/shared/contracts/language';

test('language contract shares the supported values with the runtime', () => {
  const runtime = require('../dist/runtime/platform/language.cjs');
  assert.deepEqual(runtime.LANGUAGES, APP_LANGUAGES);
  assert.equal(runtime.DEFAULT, DEFAULT_LANGUAGE);
  for (const value of APP_LANGUAGES) assert.equal(isAppLanguage(value), true);
  for (const value of ['', 'en-US', 'zh', null, {}, 1]) assert.equal(isAppLanguage(value), false);
});

test('language preload validates values and provides a removable event subscription', async () => {
  const listeners = new Map<string, (event: unknown, value: unknown) => void>();
  const calls: unknown[][] = [];
  let api: any;
  let current: unknown = 'en';
  const ipcRenderer = {
    invoke: async (...args: unknown[]) => {
      calls.push(args);
      return args[0] === LANGUAGE_CHANNELS.get ? current : { language: args[1] };
    },
    on: (channel: string, callback: (event: unknown, value: unknown) => void) => listeners.set(channel, callback),
    removeListener: (channel: string, callback: (event: unknown, value: unknown) => void) => {
      if (listeners.get(channel) === callback) listeners.delete(channel);
    },
  };
  const contextBridge = {
    exposeInMainWorld: (name: string, value: unknown) => {
      if (name === 'interfaceLanguage') api = value;
    },
  };
  const source = readFileSync(resolve('dist/host/platform-preload.cjs'), 'utf8');
  runInNewContext(source, { require: () => ({ contextBridge, ipcRenderer }), process: { argv: [] } });

  assert.equal(await api.get(), 'en');
  current = { language: 'unexpected' };
  assert.equal(await api.get(), DEFAULT_LANGUAGE);
  await api.set('zh-TW');
  const rejected = await api.set('invalid');
  assert.equal(rejected.error, '界面语言无效');
  assert.deepEqual(
    calls.map(([channel]) => channel),
    [LANGUAGE_CHANNELS.get, LANGUAGE_CHANNELS.get, LANGUAGE_CHANNELS.set],
  );

  const received: string[] = [];
  const unsubscribe = api.onChange((language: string) => received.push(language));
  listeners.get(LANGUAGE_CHANNELS.changed)?.(null, 'zh-HK');
  listeners.get(LANGUAGE_CHANNELS.changed)?.(null, { language: 'en' });
  assert.deepEqual(received, ['zh-HK']);
  unsubscribe();
  assert.equal(listeners.has(LANGUAGE_CHANNELS.changed), false);
});
