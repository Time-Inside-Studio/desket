import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../shared/ui/dialog';

type Reply = { cancelled?: boolean; token?: string; rows?: { role: string; time: number; text: string }[] };
type Call = (input: unknown) => Promise<Reply>;

// Reuse a single canvas. IPC transfers only one group of messages or one image at a time.
async function renderPages(call: Call, first: Reply, role: string, me: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const paint = canvas.getContext('2d');
  if (!paint) throw Error('canvas-unavailable');
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let top = 64;
  const reset = () => {
    top = 64;
    paint.fillStyle = '#fff';
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.textBaseline = 'top';
  };
  const flush = async () => {
    await call({ action: 'write', token: first.token, png: canvas.toDataURL('image/png').split(',')[1] });
    reset();
  };
  async function draw(text: string, header = false) {
    paint.font = header ? '28px sans-serif' : '36px sans-serif';
    const height = header ? 44 : 54;
    for (const paragraph of text.split(/\r\n?|\n/)) {
      let line = '';
      const output = async () => {
        if (top + height > 1856) await flush();
        paint.fillStyle = header ? '#236660' : '#202832';
        paint.fillText(line, 64, top, 952);
        top += height;
        line = '';
      };
      for (const { segment } of segmenter.segment(paragraph)) {
        if (line && paint.measureText(line + segment).width > 952) await output();
        line += segment;
      }
      await output();
    }
  }
  reset();
  let rows = first.rows;
  while (rows?.length) {
    for (const row of rows) {
      if (top > 1728) await flush();
      await draw('[' + new Date(row.time).toLocaleString() + '] ' + (row.role === 'user' ? me : role), true);
      await draw(row.text);
      top += 32;
    }
    rows = (await call({ action: 'read', token: first.token })).rows;
  }
  if (top > 64) await flush();
}

export function ChatFiles({
  id,
  role,
  title,
  invoke,
  refresh,
}: {
  key?: string;
  id: string;
  role: string;
  title?: string;
  invoke?: (input: unknown) => Promise<unknown>;
  refresh?: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  if (!id || !invoke) return null;
  async function run(action: string) {
    if (busy) return;
    const call: Call = async (input: object) => {
      const result = (await invoke({ ...input, id })) as Reply & { error?: string };
      if (!result || result.error) throw Error('chat-file-failed');
      return result;
    };
    setBusy(true);
    setStatus('');
    try {
      const result = await call({ action });
      if (result.cancelled) return;
      if (action === 'png') {
        try {
          await renderPages(
            call,
            result,
            role,
            t(($) => $['core-chat-files-me']),
          );
        } finally {
          await call({ action: 'finish', token: result.token });
        }
      }
      if (action === 'import') refresh?.();
      setStatus(action === 'import' ? t(($) => $['core-chat-files-loaded']) : t(($) => $['core-chat-files-done']));
    } catch {
      setStatus(t(($) => $['core-chat-files-error']));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog onOpenChange={() => setStatus('')}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          {t(($) => $['core-chat-files-trigger'])}
        </Button>
      </DialogTrigger>
      <DialogContent onEscapeKeyDown={(event) => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>{t(($) => $['core-chat-files-trigger'])}</DialogTitle>
          <DialogDescription>{t(($) => $['core-chat-files-help'])}</DialogDescription>
        </DialogHeader>
        <h3 className="break-words text-sm font-medium">
          {t(($) => $['core-chat-files-title'])} · {title}
        </h3>
        <div className="flex flex-wrap gap-control">
          <Button type="button" variant="outline" disabled={busy} onClick={() => run('txt')}>
            TXT
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => run('png')}>
            PNG
          </Button>
        </div>
        <h3 className="text-sm font-medium">{t(($) => $['core-chat-files-move'])}</h3>
        <div className="flex flex-wrap gap-control">
          <Button type="button" variant="outline" disabled={busy} onClick={() => run('json')}>
            {t(($) => $['core-chat-files-export'])}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => run('import')}>
            {t(($) => $['core-chat-files-import'])}
          </Button>
        </div>
        <div role="status" className="text-caption text-muted-foreground">
          {busy ? t(($) => $['core-chat-files-working']) : status}
        </div>
      </DialogContent>
    </Dialog>
  );
}
