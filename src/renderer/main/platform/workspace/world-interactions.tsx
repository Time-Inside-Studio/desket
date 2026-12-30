import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionRow } from '../../../shared/ui/page-layout';
import { Button } from '../../../shared/ui/button';
import { CardContent, CardHeader, CardTitle } from '../../../shared/ui/card';
import { Collapsible } from '../../../shared/ui/collapsible';
import { MultiSelect } from '../../../shared/ui/multi-select';
import { command } from '../api';

import { InlineChat } from '../inline-chat';
import { ThemeCard } from '../theme';

interface WorldSession {
  id: string;
  instanceIds: string[];
  label: string;
  turn: number;
  total: number;
  degraded: string[];
  names?: string[];
  reason: string;
}

export interface WorldInteractionsProps {
  view: {
    instances?: { phase: string; instanceId: string; characterId: string; version: string }[];
    items: { characterId: string; version: string; name: string }[];
    canManage: boolean;
    world?: {
      suspended: boolean;
      sessions: WorldSession[];
      contacts: { a: string; b: string }[];
      history: WorldSession[];
    };
    multiChat?: { active?: boolean; autonomous?: boolean; sessionId?: string };
    pluginInteractions?: { hash: string; id: string; title: string; packageId: string }[];
  };
  busy: boolean;
  act: (action: () => Promise<unknown>) => Promise<unknown>;
  pageVisible: boolean;
  chatOpen: boolean;
  setChatOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function WorldInteractions({ view, busy, act, pageVisible, chatOpen, setChatOpen }: WorldInteractionsProps) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<string[]>([]);
  const rows = (view.instances || []).filter((row) => row.phase === 'running');
  const selected = chosen.filter((id) => rows.some((row) => row.instanceId === id));
  const name = (id: string) => {
    const row = rows.find((instance) => instance.instanceId === id);
    return (
      view.items.find((item) => item.characterId === row?.characterId && item.version === row?.version)?.name || id
    );
  };
  const world = view.world;
  if (!world && !view.multiChat) return null;
  const blocked = busy || !view.canManage || !!view.multiChat?.active;
  const worldDisabled = blocked || selected.length < 2 || !world;
  const actions = (
    <>
      <Button
        id="world-greet"
        variant="outline"
        disabled={worldDisabled}
        onClick={() => act(() => command('world-start', { instanceIds: selected, kind: 'greet' }))}
      >
        {t(($) => $['core-world-greet'])}
      </Button>
      <Button
        id="world-together"
        variant="outline"
        disabled={worldDisabled}
        onClick={() => act(() => command('world-start', { instanceIds: selected, kind: 'together' }))}
      >
        {t(($) => $['core-world-together'])}
      </Button>
    </>
  );
  return (
    <ThemeCard id="world-interactions">
      <CardHeader>
        <CardTitle>{t(($) => $['core-world-title'])}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid min-w-0 items-center gap-control sm:grid-cols-[auto_minmax(0,1fr)]">
          <label className="text-caption font-medium" htmlFor="world-participants">
            {t(($) => $['core-world-participants'])}
          </label>
          <MultiSelect
            visible={pageVisible}
            id="world-participants"
            label={t(($) => $['core-world-participants'])}
            disabled={blocked}
            empty={t(($) => $['core-world-empty'])}
            limit={4}
            value={selected}
            onChange={setChosen}
            options={rows.map((row) => ({ value: row.instanceId, label: name(row.instanceId) }))}
          />
        </div>
        <InlineChat
          pageVisible={pageVisible}
          open={chatOpen}
          setOpen={setChatOpen}
          manageable={!busy && view.canManage && !!view.multiChat}
          status={view.multiChat}
          selected={selected}
          roleName={name}
          characterName={(id: string, fallback: string) =>
            view.items.find((item) => item.characterId === id)?.name || fallback
          }
          actions={actions}
        >
          {(view.pluginInteractions || []).length > 0 && (
            <ActionRow>
              {view.pluginInteractions?.map((item) => (
                <Button
                  key={item.hash + ':' + item.id}
                  variant="outline"
                  disabled={worldDisabled}
                  onClick={() =>
                    act(() => command('world-plugin-start', { hash: item.hash, id: item.id, instanceIds: selected }))
                  }
                >
                  {item.title} / {item.packageId}
                </Button>
              ))}
            </ActionRow>
          )}
          {world?.suspended && <p role="status">{t(($) => $['core-world-paused'])}</p>}
          {world?.sessions
            .filter((session) => session.id !== view.multiChat?.sessionId)
            .map((session) => (
              <div
                className="roster-row py-panel border-b border-border"
                key={session.id}
                data-world-session={session.id}
              >
                <strong>{session.instanceIds.map(name).join(' / ')}</strong>
                <p className="world-phase" aria-live="polite">
                  {session.label} / {session.turn}/{session.total}
                </p>
                {session.degraded.map((text) => (
                  <p className="small muted text-caption" key={text}>
                    {text}
                  </p>
                ))}
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => act(() => command('world-cancel', { sessionId: session.id }))}
                >
                  {t(($) => $['core-world-end'])}
                </Button>
              </div>
            ))}
          {view.multiChat?.active && !chatOpen && (
            <p className="small muted text-caption" role="status">
              {t(($) => $['core-world-chatting'])}
            </p>
          )}
          {world && world.contacts.length > 0 && (
            <p className="small muted text-caption" role="status">
              {t(($) => $['core-world-contacts'], {
                contacts: world.contacts.map((contact) => name(contact.a) + ' ↔ ' + name(contact.b)).join('；'),
              })}
            </p>
          )}
        </InlineChat>
        {world && (
          <Collapsible
            className="inline-chat-details mt-tight border-t border-border"
            label={t(($) => $['core-world-recent'])}
          >
            <div className="inline-chat-disclosure grid gap-control pb-control min-w-0">
              {!world.history.length && (
                <p className="small muted text-caption">{t(($) => $['core-world-no-recent'])}</p>
              )}
              {world.history.slice(0, 3).map((session) => (
                <p className="small muted text-caption" key={session.id}>
                  {(session.names || session.instanceIds.map(name)).join(' / ')}：{session.reason}
                  {session.degraded.length ? '（' + session.degraded.join('；') + '）' : ''}
                </p>
              ))}
              <p className="small muted text-caption">{t(($) => $['core-world-canon-note'])}</p>
            </div>
          </Collapsible>
        )}
      </CardContent>
    </ThemeCard>
  );
}
