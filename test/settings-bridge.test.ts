import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createFieldFactory, setField } from '../src/renderer/main/scripts/settings-bridge/field';
import type { Block, Field, Model } from '../src/renderer/main/platform/settings-model';
import { settingsResources } from '../src/renderer/shared/settings-text';

test('development rebuilds track every imported settings bridge module', () => {
  const { compile } = require('../tools/build-runtime.cts');
  const watched = new Set<string>();
  const scripts = 'src/renderer/main/scripts';
  compile(`${scripts}/platform-settings.ts`, watched);
  assert.ok(watched.has(`${scripts}/platform-settings.ts`));
  assert.ok(watched.has(`${scripts}/settings-bridge/field.ts`));
  assert.ok(watched.has(`${scripts}/settings-bridge/extensions.ts`));
});

describe('settings field drafts', () => {
  test('translates automatic display selection and keeps device labels intact', () => {
    const field = createFieldFactory(() => ({ displays: [{ id: '1', label: 'External' }], isRole: false }))(
      'displayId',
      { type: 'display' },
      'auto',
    );
    const automatic = field.options?.auto;
    assert.ok(typeof automatic === 'function');
    for (const catalog of Object.values(settingsResources)) {
      assert.equal(automatic(catalog), catalog['settings-follow-current-location']);
    }
    assert.equal(field.options?.['1'], 'External');
  });

  test('retains changed values when a control is replaced and a revision is advanced', () => {
    const field = createFieldFactory(() => ({ displays: [], isRole: false }))('height', { type: 'number' }, 390);
    const control = { value: '425' } as HTMLInputElement;
    field.attach?.(control);
    assert.equal(field.value, 425);
    setField(field, 440);
    assert.equal(field.value, 440);
    field.attach?.(null);
    assert.equal(field.value, 440);
    field.attach?.({ value: '440' } as HTMLInputElement);
    assert.equal(field.value, 440);
  });

  test('preserves unavailable selections and role-localized labels', () => {
    const field = createFieldFactory(() => ({
      displays: [],
      isRole: true,
      localized: { en: { labels: { outfits: { old: 'Old outfit' } } } },
    }))('outfit', { type: 'select', options: { available: 'Available' } }, 'old');
    assert.deepEqual(field.options, { available: 'Available', old: 'old' });
    assert.equal(field.unavailableOption, 'old');
    assert.deepEqual(field.localizedOptions?.en, { old: 'Old outfit' });
  });

  test('reads attached boolean controls and calls change handlers', () => {
    let changed: string | number | boolean = false;
    const field = createFieldFactory(() => ({ displays: [], isRole: false }))('enabled', { type: 'boolean' }, false, {
      onChange: (value) => {
        changed = value;
      },
    });
    field.change(true);
    assert.equal(changed, true);
    field.attach?.({ checked: false } as HTMLInputElement);
    assert.equal(field.value, false);
  });
});

test('bundled settings save extension drafts with their revision and service selections', async () => {
  const extensions = {
    revision: 'extension-revision',
    data: {
      chat: {
        streaming: true,
        failover: false,
        allowUncertain: false,
        fallbackConnectionId: null,
        fallbackModel: '',
        fallbackMaxOutputTokens: 200,
        fallbackVision: false,
        fallbackStreaming: false,
      },
      embedding: {
        enabled: false,
        connectionId: null,
        protocol: 'compatible',
        model: '',
        revision: '',
        dimensions: 768,
      },
      backend: { enabled: false, connectionId: null, collection: 'pet-memory' },
    },
  };
  const platform = {
    revision: 'platform-revision',
    extensions,
    schema: {},
    defaults: {},
    sharedMemory: null,
    connections: [
      { id: 'chat-service', name: 'Chat service', type: 'chat' },
      { id: 'responses-service', name: 'Responses service', type: 'responses' },
    ],
  };
  let model: Model;
  let saved: { revision: string; uiRevision: number; data: typeof extensions.data };
  const window = {
    platform: {
      async settings(command: string, input: typeof saved) {
        if (command === 'ui') return { revision: 7, items: [] };
        if (command === 'platform') return platform;
        if (command === 'extensions-save') {
          saved = input;
          return platform;
        }
        throw Error(command);
      },
    },
    renderPlatformSettings(_mode: string, next: Model) {
      model = next;
    },
  };
  runInNewContext(readFileSync('dist/runtime/platform-settings.js', 'utf8'), {
    window,
    document: {},
    structuredClone,
    console,
  });
  const settings = (
    window as typeof window & {
      PlatformSettings: { connect: (options: object) => void; openPlatform: (section: string) => Promise<boolean> };
    }
  ).PlatformSettings;
  settings.connect({ status: () => {}, runtime: () => null, navigate: () => {}, library: () => ({ items: [] }) });
  await settings.openPlatform('links');
  const stepper = model.header?.find((block) => block.type === 'group' && block.kind === 'stepper');
  assert.ok(stepper && stepper.type === 'group');
  const extensionStep = stepper.blocks.find((block) => block.type === 'action' && block.id === 'ai-tab-extensions');
  assert.ok(extensionStep);
  assert.equal(extensionStep.type, 'action');
  await (extensionStep.run as () => Promise<void>)();
  const findField = (blocks: Block[], id: string): Field | undefined => {
    for (const block of blocks) {
      if (block.type === 'field' && block.id === id) return block;
      if (block.type === 'group') {
        const found = findField(block.blocks, id);
        if (found) return found;
      }
    }
  };
  const fallback = findField(model.controls ?? [], 'ext-chat-fallbackConnectionId');
  const embedding = findField(model.controls ?? [], 'ext-embedding-connectionId');
  assert.ok(fallback && embedding);
  assert.ok(fallback.options?.['responses-service']);
  assert.equal(embedding.options?.['responses-service'], undefined);
  fallback.change('responses-service');
  embedding.change('chat-service');
  await (model.save as () => Promise<void>)();
  assert.equal(saved.revision, 'extension-revision');
  assert.equal(saved.uiRevision, 7);
  assert.equal(saved.data.chat.fallbackConnectionId, 'responses-service');
  assert.equal(saved.data.embedding.connectionId, 'chat-service');
  assert.equal(saved.data.backend.connectionId, null);
});
