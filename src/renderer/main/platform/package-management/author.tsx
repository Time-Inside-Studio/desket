import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy } from 'lucide-react';
import { Button } from '../../../shared/ui/button';
import { NativeSelect } from '../../../shared/ui/native-select';
import { Field } from '../../../shared/ui/field';
import { Input } from '../../../shared/ui/input';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../../shared/ui/card';
import { packageCommand as call } from '../api';
import type { PackageActionProps } from './inventory';
import {
  packageAuthorKinds,
  packageAuthorFields,
  packageTypes,
  translateKnown,
} from '../../../shared/dynamic-selectors';
import { Collapsible } from '../../../shared/ui/collapsible';
import { Textarea } from '../../../shared/ui/textarea';
import { ActionRow } from '../../../shared/ui/page-layout';
import { initialManifest, type AuthorManifest } from './author-manifest';
import { ArtworkPreset } from './artwork-preset';
import { PackageDebug } from './debug';

export function Author({ act, busy, notify, types }: PackageActionProps & { types: Record<string, string> }) {
  const { t } = useTranslation();
  const { t: authorText } = useTranslation('package-author');
  const [source, setSource] = useState<{ token: string; sourceName: string } | null>(null),
    [manifest, setManifest] = useState<AuthorManifest>(() =>
      initialManifest(
        'character',
        authorText(($) => $['package-author-default-name']),
      ),
    ),
    [raw, setRaw] = useState(''),
    [key, setKey] = useState<{ token: string; name: string } | null>(null),
    [keyId, setKeyId] = useState('local.author.key'),
    [preset, setPreset] = useState('balanced'),
    [checked, setChecked] = useState<{ files: number; bytes: number } | null>(null),
    [built, setBuilt] = useState<{ token: string; fileName: string; archiveBytes?: number } | null>(null);
  const patch = (value: Partial<AuthorManifest>) => {
    setManifest((previous: AuthorManifest) => ({ ...previous, ...value }));
    setRaw('');
    setChecked(null);
    setBuilt(null);
  };
  const value = () => (raw ? JSON.parse(raw) : manifest);
  const select = () =>
    act(async () => {
      const r = await call('author-project');
      if (r.cancelled) return;
      setSource(r);
      setChecked(null);
      setBuilt(null);
      if (r.manifest) {
        setManifest(r.manifest);
        setRaw('');
      }
    });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{authorText(($) => $['package-author-title'])}</CardTitle>
        <CardDescription>{authorText(($) => $['package-author-help'])}</CardDescription>
      </CardHeader>
      <CardContent>
        <ActionRow>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              act(async () => {
                await call('copy-author-guide');
                notify(authorText(($) => $['package-author-guide-copied']));
              })
            }
          >
            <Copy />
            {authorText(($) => $['package-author-guide'])}
          </Button>
          <span className="text-body text-muted-foreground">{authorText(($) => $['package-author-guide-help'])}</span>
        </ActionRow>
        <PackageDebug act={act} busy={busy} notify={notify} />
        <ActionRow>
          <label>
            {authorText(($) => $['package-author-type'])}{' '}
            <NativeSelect
              aria-label={authorText(($) => $['package-author-type-label'])}
              value={manifest.packageType}
              disabled={busy}
              onChange={(e) => {
                setManifest(
                  initialManifest(
                    e.target.value,
                    authorText(($) => $['package-author-default-name']),
                  ),
                );
                setRaw('');
                setChecked(null);
                setBuilt(null);
              }}
            >
              {Object.entries(types).map(([id, title]) => (
                <option key={id} value={id}>
                  {translateKnown(t, packageTypes, id, title)}
                </option>
              ))}
            </NativeSelect>
          </label>
        </ActionRow>
        <ActionRow>
          <Button variant="outline" disabled={busy} onClick={select}>
            {authorText(($) => $['package-author-open-project'])}
          </Button>
          <span>{source?.sourceName || authorText(($) => $['package-author-no-project'])}</span>
        </ActionRow>
        <div className="package-fields grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-field my-panel">
          {['packageId', 'publisherId', 'name', 'version', 'license', 'host'].map((id) => (
            <Field key={id} className="my-0" label={translateKnown(t, packageAuthorFields, id, id)}>
              <Input
                aria-label={authorText(($) => $['package-author-field-label'], {
                  title: translateKnown(t, packageAuthorFields, id, id),
                })}
                value={manifest[id] || ''}
                disabled={busy}
                onChange={(e) => patch({ [id]: e.target.value })}
              />
            </Field>
          ))}
        </div>
        {manifest.packageType === 'asset-extension' && (
          <ActionRow>
            <label>
              {authorText(($) => $['package-author-kind'])}{' '}
              <NativeSelect
                value={manifest.contentKind}
                onChange={(e) =>
                  patch({
                    contentKind: e.target.value,
                    ...(e.target.value === 'media'
                      ? { contentManifest: undefined }
                      : {
                          contentManifest:
                            e.target.value === 'appearance' ? 'payload/character-pack.json' : 'payload/content.json',
                        }),
                  })
                }
              >
                {['media', 'appearance', 'theme', 'story'].map((id) => (
                  <option key={id} value={id}>
                    {translateKnown(t, packageAuthorKinds, id, id)}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label>
              {authorText(($) => $['package-author-target-scope'])}{' '}
              <NativeSelect
                value={manifest.target?.characterId ? 'characterId' : 'groupId'}
                onChange={(e) =>
                  patch({
                    target: { [e.target.value]: e.target.value === 'groupId' ? 'ungrouped' : 'local.companion' },
                  })
                }
              >
                <option value="groupId">{authorText(($) => $['package-author-collection'])}</option>
                <option value="characterId">{authorText(($) => $['package-author-character'])}</option>
              </NativeSelect>
            </label>
            <Input
              aria-label={authorText(($) => $['package-author-target-id'])}
              value={manifest.target?.characterId || manifest.target?.groupId || ''}
              onChange={(e) =>
                patch({ target: { [manifest.target?.characterId ? 'characterId' : 'groupId']: e.target.value } })
              }
            />
          </ActionRow>
        )}
        {manifest.contentManifest && (
          <label>
            {authorText(($) => $['package-author-manifest'])}
            <Input value={manifest.contentManifest} onChange={(e) => patch({ contentManifest: e.target.value })} />
          </label>
        )}
        <Collapsible label={authorText(($) => $['package-author-full-manifest'])}>
          <label>
            {authorText(($) => $['package-author-json'])}
            <Textarea
              aria-label={authorText(($) => $['package-author-metadata'])}
              rows={14}
              value={raw || JSON.stringify(manifest, null, 2)}
              onChange={(e) => {
                setRaw(e.target.value);
                setChecked(null);
                setBuilt(null);
              }}
            />
          </label>
        </Collapsible>
        <ActionRow>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const r = await call('author-key');
                if (!r.cancelled) setKey(r);
              })
            }
          >
            {authorText(($) => $['package-author-choose-key'])}
          </Button>
          <span>{key?.name || authorText(($) => $['package-author-key-hint'])}</span>
          <Input
            aria-label={authorText(($) => $['package-author-signing-key'])}
            value={keyId}
            onChange={(e) => setKeyId(e.target.value)}
          />
        </ActionRow>
        {manifest.packageType === 'character' && (
          <ArtworkPreset
            value={preset}
            disabled={busy}
            onChange={(next) => {
              setPreset(next);
              setBuilt(null);
            }}
          />
        )}
        <ActionRow>
          <Button
            id="package-author-check"
            disabled={busy || !source}
            onClick={() =>
              act(async () => {
                setChecked(await call('author-check', { token: source.token, manifest: value() }));
                notify(authorText(($) => $['package-author-checked']));
              })
            }
          >
            {authorText(($) => $['package-author-check'])}
          </Button>
          <Button
            id="package-author-pack"
            disabled={busy || !checked}
            onClick={() =>
              act(async () => {
                const r = await call('author-pack', {
                  token: source.token,
                  manifest: value(),
                  preset: value().packageType === 'character' ? preset : undefined,
                  keyToken: key?.token,
                  keyId,
                });
                if (!r.cancelled) {
                  setBuilt(r);
                  notify(authorText(($) => $['package-author-built']));
                }
              })
            }
          >
            {authorText(($) => $['package-author-build'])}
          </Button>
          {built && (
            <Button
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const r = await call('deliver', { token: built.token });
                  if (!r.cancelled) notify(authorText(($) => $['package-author-delivered']));
                })
              }
            >
              {authorText(($) => $['package-author-deliver'])}
            </Button>
          )}
        </ActionRow>
        {checked && (
          <p role="status">
            {authorText(($) => $['package-author-checked-summary'], {
              count: checked.files,
              size: (checked.bytes / 1048576).toFixed(1),
            })}
          </p>
        )}
        {built && (
          <p role="status">
            {authorText(($) => $['package-author-built-summary'], { name: built.fileName })}
            {built.archiveBytes && ` / ${(built.archiveBytes / 1048576).toFixed(1)} MiB`}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
