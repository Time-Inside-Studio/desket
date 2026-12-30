import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Users } from 'lucide-react';
import { NativeSelect } from '../../../shared/ui/native-select';
import { ActionRow, Notice } from '../../../shared/ui/page-layout';
import { Button } from '../../../shared/ui/button';
import { Badge } from '../../../shared/ui/badge';
import { CardContent, CardDescription, CardHeader, CardTitle } from '../../../shared/ui/card';
import { PageSkeleton } from '../../../shared/ui/skeleton';
import { command } from '../api';
import { notify } from '../notifications';
import { ThemeCard } from '../theme';

import type { RoleTarget } from './model';

interface SeriesRelation {
  id: string;
  name: string;
  status: string;
  targetName?: string;
  entityId?: string;
  declared?: boolean;
  manual?: boolean;
  warning?: string;
}

interface SeriesData {
  revision: number;
  relations: SeriesRelation[];
  candidates: { characterId: string; version: string; name: string; packageVersion: string }[];
}

interface SeriesBindingsProps {
  target: RoleTarget | null;
  busy: boolean;
  act: (action: () => Promise<unknown>) => Promise<unknown>;
  revision: number;
}

export function SeriesBindings({ target, busy, act, revision }: SeriesBindingsProps) {
  const { t } = useTranslation();
  const [data, setData] = useState<SeriesData | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const generation = useRef(0);
  useEffect(() => {
    const token = ++generation.current;
    setData(null);
    setChoices({});
    setError('');
    if (target)
      command('series', target)
        .then((result) => {
          if (token === generation.current) setData(result);
        })
        .catch((failure) => {
          if (token === generation.current) setError(failure.message);
        });
    return () => {
      generation.current++;
    };
  }, [target?.characterId, target?.version, revision]);
  const status: Record<string, string> = {
    declared: t(($) => $['core-series-declared']),
    reviewed: t(($) => $['core-series-reviewed']),
    manual: t(($) => $['core-series-manual']),
    pending: t(($) => $['core-series-pending']),
    stale: t(($) => $['core-series-stale']),
  };
  const save = (relation: SeriesRelation, remove = false) =>
    act(async () => {
      if (!data) return;
      const token = generation.current;
      const [targetCharacterId, targetVersion] = (choices[relation.id] || '').split('|');
      await command(remove ? 'series-unbind' : 'series-bind', {
        ...target,
        relationId: relation.id,
        targetCharacterId,
        targetVersion,
        revision: data.revision,
      });
      const fresh = await command('series', target);
      notify(remove ? t(($) => $['core-series-unbound']) : t(($) => $['core-series-saved']));
      if (token === generation.current) {
        setData(fresh);
        setChoices({});
      }
    });
  if (data && !data.relations.length && !error) return null;
  return (
    <ThemeCard className="series-bindings settings-section-card mt-panel shadow-raised">
      <CardHeader>
        <CardTitle className="flex items-center gap-compact">
          <Users className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>{t(($) => $['core-series-title'])}</span>
        </CardTitle>
        <CardDescription>{t(($) => $['core-series-help'])}</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <Notice tone="error">{error}</Notice>
        ) : !data ? (
          <PageSkeleton label={t(($) => $['core-series-loading'])} />
        ) : (
          data.relations.map((relation) => (
            <ActionRow
              className="my-0 border-t border-border py-control"
              key={relation.id}
              data-series-relation={relation.id}
            >
              <label>
                {relation.name}{' '}
                <Badge variant="outline">{status[relation.status] || t(($) => $['core-series-pending'])}</Badge>
                <span className="small muted text-caption">
                  {' '}
                  → {relation.targetName || t(($) => $['core-series-no-match'])}
                  {relation.entityId ? ' / ' + relation.entityId : ''}
                </span>
                <NativeSelect
                  aria-label={t(($) => $['core-series-identity'], { name: relation.name })}
                  value={choices[relation.id] || ''}
                  disabled={busy || !!relation.declared}
                  onChange={(event) => setChoices((current) => ({ ...current, [relation.id]: event.target.value }))}
                >
                  <option value="">{t(($) => $['core-series-choose'])}</option>
                  {data.candidates.map((candidate) => (
                    <option
                      key={candidate.characterId + '|' + candidate.version}
                      value={candidate.characterId + '|' + candidate.version}
                    >
                      {candidate.name} / {candidate.packageVersion}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <Button
                variant="outline"
                disabled={busy || !choices[relation.id] || !!relation.declared}
                onClick={() => save(relation)}
              >
                {t(($) => $['core-series-save'])}
              </Button>
              {relation.manual ? (
                <Button variant="outline" disabled={busy} onClick={() => save(relation, true)}>
                  {t(($) => $['core-series-unbind'])}
                </Button>
              ) : null}
              {relation.warning ? <span role="status">{relation.warning}</span> : null}
            </ActionRow>
          ))
        )}
      </CardContent>
    </ThemeCard>
  );
}
