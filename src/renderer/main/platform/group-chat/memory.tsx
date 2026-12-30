import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { ActionRow } from '../../../shared/ui/page-layout';
import { Textarea } from '../../../shared/ui/textarea';
import type { ChatAction, ChatParticipant, ChatRecord, MemoryCandidateData, MemoryReceipt } from './types';

export function MemoryCandidate({
  candidate,
  row,
  receipt,
  disabled,
  act,
  characterName,
}: {
  key?: string;
  candidate: MemoryCandidateData;
  row: ChatRecord;
  receipt?: MemoryReceipt;
  disabled: boolean;
  act: ChatAction;
  characterName: (id: string, fallback: string) => string;
}) {
  const { t } = useTranslation('group-chat');
  const locked = receipt?.results.some((result) => result.ok) ?? false;
  const [text, setText] = useState(candidate.text);
  const [targets, setTargets] = useState<string[]>([]);
  const available = (id: string) => !receipt?.results.some((result) => result.characterId === id && result.ok);
  const selected = targets.filter(available);
  const participants: ChatParticipant[] = row.participants;
  return (
    <div className="inline-chat-candidate grid gap-compact border-t border-border pt-control">
      <Textarea
        className="min-h-[3em] resize-y border-border p-compact"
        aria-label={t(($) => $['group-chat-memory'])}
        maxLength={500}
        value={text}
        disabled={disabled || locked}
        onChange={(event) => setText(event.target.value)}
      />
      <ActionRow>
        {participants.map((person) => (
          <label key={person.characterId}>
            <Input
              type="checkbox"
              checked={selected.includes(person.characterId)}
              disabled={disabled || !available(person.characterId)}
              onChange={(event) =>
                setTargets(
                  event.target.checked
                    ? [...selected, person.characterId]
                    : selected.filter((id) => id !== person.characterId),
                )
              }
            />
            {characterName(person.characterId, person.name)}
          </label>
        ))}
      </ActionRow>
      <Button
        className="justify-self-start"
        type="button"
        variant="outline"
        disabled={disabled || row.profileMismatch || !selected.length || !text.trim()}
        onClick={() => void act('confirm', { sessionId: row.id, candidateId: candidate.id, text, targets: selected })}
      >
        {t(($) => $['group-chat-confirm-memory'])}
      </Button>
      <p className="text-caption text-muted-foreground" role="status">
        {receipt?.results
          .map((result) => {
            const fallback =
              row.participants.find((person) => person.characterId === result.characterId)?.name || result.characterId;
            return `${characterName(result.characterId, fallback)}：${result.ok ? t(($) => $['group-chat-written']) : result.error}`;
          })
          .join('；') || t(($) => $['group-chat-not-written'])}
      </p>
    </div>
  );
}
