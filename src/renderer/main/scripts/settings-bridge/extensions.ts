import type { Block, Field } from '../../platform/settings-model';
import type { SettingsSelector, SettingsTranslate } from '../../../shared/settings-text';

type Label = string | SettingsSelector;
type Group = Extract<Block, { type: 'group' }>;
type Note = Extract<Block, { type: 'note' }>;
type Definition = { title: Label; help: Label; tip?: Label; fields: Record<string, [Label, string?, Record<string, Label>?]> };
type SavedExtensions = {
  chat: Record<string, string | number | boolean | null> & {
    failover: boolean;
    fallbackModel: string;
    streaming: boolean;
  };
  embedding: Record<string, string | number | boolean | null> & { enabled: boolean; model: string; dimensions: number };
  backend: Record<string, string | number | boolean | null> & { enabled: boolean; collection: string };
};
type LocalNlp = {
  installed?: boolean;
  error?: unknown;
  errorCode?: string;
  name: string;
  capabilities?: { tokenize?: boolean; embed?: boolean };
};
type Dependencies = {
  saved: SavedExtensions;
  connections: Array<{ id: string; name: string; type: string }>;
  localNlp?: LocalNlp;
  mapped: (
    specs: Record<string, { label: Label; type?: string; options?: Record<string, Label>; min: number }>,
    source: Record<string, string | number | boolean | null>,
    prefix: string,
  ) => Record<string, Field>;
  group: (kind: Group['kind'], blocks: Block[], options?: Partial<Omit<Group, 'type' | 'kind' | 'blocks'>>) => Group;
  dynamicNote: (format: (text: SettingsTranslate) => string, options?: Partial<Note>) => Note;
};

export function extensionCards({ saved, connections, localNlp, mapped, group, dynamicNote }: Dependencies) {
  const options = (rows: Dependencies['connections']) => Object.fromEntries(rows.map((row) => [row.id, row.name]));
  const services = {
    '': ($: Parameters<SettingsSelector>[0]) => $['settings-not-selected'],
    ...options(connections.filter((connection) => connection.type === 'chat')),
  };
  const chatServices = {
    '': ($: Parameters<SettingsSelector>[0]) => $['settings-not-selected'],
    ...options(connections.filter((connection) => ['chat', 'responses', 'messages', 'interactions'].includes(connection.type))),
  };
  const definitions: Record<keyof SavedExtensions, Definition> = {
    chat: {
      title: ($) => $['settings-chat-response'],
      help: ($) => $['settings-streaming-help'],
      tip: ($) =>
        $[
          'settings-automatically-fail-over-between-the-primary-model-and-one-backup-both-attempts-may-incur-charges-streaming-first-shows-a-draft-actions-and-final-records-wait-for-final-validation'
        ],
      fields: {
        streaming: [($) => $['settings-stream-dialogue'], 'boolean'],
        failover: [($) => $['settings-enable-automatic-failover'], 'boolean'],
        allowUncertain: [
          ($) =>
            $[
              'settings-allow-failover-when-the-result-is-uncertain-such-as-after-a-timeout-may-incur-duplicate-charges'
            ],
          'boolean',
        ],
        fallbackConnectionId: [($) => $['settings-backup-api-service'], 'select', chatServices],
        fallbackModel: [($) => $['settings-backup-model-name']],
        fallbackMaxOutputTokens: [($) => $['settings-backup-maximum-output-tokens'], 'number'],
        fallbackVision: [($) => $['settings-i-have-verified-image-support-for-this-service-and-model'], 'boolean'],
        fallbackStreaming: [($) => $['settings-stream-fallback-model'], 'boolean'],
      },
    },
    embedding: {
      title: ($) => $['settings-vector-memory'],
      help: ($) => $['settings-vector-memory-short'],
      tip: ($) =>
        $[
          'settings-when-enabled-memory-text-and-queries-are-sent-to-the-selected-service-encoding-charges-may-apply-the-local-service-needs-to-be-running-first'
        ],
      fields: {
        enabled: [($) => $['settings-enable-vector-recall'], 'boolean'],
        connectionId: [($) => $['settings-vector-api-service'], 'select', services],
        protocol: [
          ($) => $['settings-service-protocol'],
          'select',
          { compatible: ($) => $['settings-embeddings-compatible'], ollama: 'Ollama' },
        ],
        model: [($) => $['settings-model-name']],
        revision: [($) => $['settings-model-weights-version-or-commit-digest']],
        dimensions: [($) => $['settings-vector-dimensions'], 'number'],
      },
    },
    backend: {
      title: ($) => $['settings-external-memory-backend'],
      help: ($) => $['settings-external-memory-short'],
      tip: ($) =>
        $[
          'settings-qdrant-stores-memory-vectors-and-copies-the-local-application-controls-access-and-validates-them-it-falls-back-locally-when-offline'
        ],
      fields: {
        enabled: [($) => $['settings-enable-qdrant-sync-and-search'], 'boolean'],
        connectionId: [($) => $['settings-qdrant-service'], 'select', services],
        collection: [($) => $['settings-dedicated-collection-name-starts-with-pet']],
      },
    },
  };
  const fields = Object.fromEntries(
    (Object.keys(definitions) as Array<keyof SavedExtensions>).map((key) => {
      const specs = Object.fromEntries(
        Object.entries(definitions[key].fields).map(([name, [label, type, choices]]) => [
          name,
          { label, type, options: choices, min: 1 },
        ]),
      );
      return [key, mapped(specs, saved[key], 'ext-' + key + '-')];
    }),
  ) as Record<keyof SavedExtensions, Record<string, Field>>;
  const chatCard = group(
    'purpose-card',
    [
      fields.chat.streaming,
      fields.chat.failover,
      group(
        'collapsible',
        [
          fields.chat.allowUncertain,
          fields.chat.fallbackConnectionId,
          fields.chat.fallbackModel,
          fields.chat.fallbackMaxOutputTokens,
          fields.chat.fallbackVision,
          fields.chat.fallbackStreaming,
        ],
        {
          title: ($) => $['settings-fallback-details'],
          formatSummary: (text) => {
            if (!saved.chat.failover) return text(($) => $['settings-fallback-disabled']);
            if (!saved.chat.fallbackModel) return text(($) => $['settings-fallback-enabled']);
            return text(($) => $['settings-fallback-model-summary'], { model: saved.chat.fallbackModel });
          },
          defaultOpen: saved.chat.failover,
        },
      ),
    ],
    {
      id: 'ext-card-chat',
      icon: 'chat',
      title: definitions.chat.title,
      subtitle: definitions.chat.help,
      tip: definitions.chat.tip,
    },
  );
  const nlpErrors: Record<string, SettingsSelector> = {
    'invalid-path': ($) => $['settings-local-nlp-invalid-path'],
    'invalid-manifest': ($) => $['settings-local-nlp-invalid-manifest'],
    incompatible: ($) => $['settings-local-nlp-incompatible'],
    'missing-entry': ($) => $['settings-local-nlp-missing-entry'],
    integrity: ($) => $['settings-local-nlp-integrity'],
  };
  const nlpStatus = dynamicNote(
    (text) => {
      if (!localNlp?.installed) return text(($) => $['settings-local-nlp-builtin'], { path: 'extensions/local-nlp/' });
      if (localNlp.error) {
        const detail = text(nlpErrors[localNlp.errorCode] ?? (($) => $['settings-local-nlp-read-error']));
        return text(($) => $['settings-local-nlp-fallback'], { detail });
      }
      const toggle = (enabled?: boolean) => text(enabled ? ($) => $['settings-on'] : ($) => $['settings-off']);
      return text(($) => $['settings-local-nlp-detected'], {
        name: localNlp.name,
        tokenize: toggle(localNlp.capabilities?.tokenize),
        embed: toggle(localNlp.capabilities?.embed),
      });
    },
    { style: 'help' },
  );
  const embeddingCard = group(
    'purpose-card',
    [
      nlpStatus,
      group(
        'collapsible',
        [
          fields.embedding.connectionId,
          fields.embedding.protocol,
          fields.embedding.model,
          fields.embedding.revision,
          fields.embedding.dimensions,
        ],
        {
          title: ($) => $['settings-embedding-connection-parameters'],
          formatSummary: (text) =>
            saved.embedding.enabled && saved.embedding.model
              ? text(($) => $['settings-embedding-model-summary'], {
                  model: saved.embedding.model,
                  dimensions: saved.embedding.dimensions,
                })
              : text(($) => $['settings-disabled']),
          defaultOpen: saved.embedding.enabled,
        },
      ),
    ],
    {
      id: 'ext-card-embedding',
      icon: 'memory',
      title: definitions.embedding.title,
      subtitle: definitions.embedding.help,
      tip: definitions.embedding.tip,
      headerToggle: fields.embedding.enabled,
    },
  );
  const backendCard = group(
    'purpose-card',
    [
      group('collapsible', [fields.backend.connectionId, fields.backend.collection], {
        title: ($) => $['settings-qdrant-collection-configuration'],
        summary: saved.backend.enabled ? saved.backend.collection : ($) => $['settings-disabled'],
        defaultOpen: saved.backend.enabled,
      }),
    ],
    {
      id: 'ext-card-backend',
      icon: 'database',
      title: definitions.backend.title,
      subtitle: definitions.backend.help,
      tip: definitions.backend.tip,
      headerToggle: fields.backend.enabled,
    },
  );
  return { fields, chatCard, embeddingCard, backendCard };
}
