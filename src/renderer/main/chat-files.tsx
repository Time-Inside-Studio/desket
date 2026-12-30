import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowUpDown,
  Check,
  Copy,
  Download,
  FileText,
  FolderDown,
  HardDriveDownload,
  HardDriveUpload,
  Image as ImageIcon,
  Upload,
} from 'lucide-react';
import { Button } from '../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../shared/ui/dialog';
import { cn } from '../shared/ui/utils';

type Reply = { cancelled?: boolean; token?: string; rows?: { role: string; time: number; text: string }[] };
type Call = (input: object) => Promise<Reply>;

export type ExportableSession = {
  id: string;
  title: string;
  messageCount?: number;
};

// Layout one image at a time. Delay allocation until the exact content height is known.
async function renderPages(
  call: Call,
  first: Reply,
  role: string,
  me: string,
  avatar?: string,
  next?: (page: number) => Promise<boolean>,
) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  const paint = canvas.getContext('2d');
  if (!paint) throw Error('canvas-unavailable');
  let photo: HTMLImageElement | undefined;
  if (avatar && /^(data:image\/|blob:|desket:|https?:\/\/desket\.)/.test(avatar)) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = avatar;
    try {
      await img.decode();
      photo = img;
    } catch {
      /* Initials are also used for packs without artwork. */
    }
  }
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const font = '36px sans-serif';
  const header = 136,
    limit = 8192 - 40,
    lineHeight = 52;
  let top = header,
    page = 0;
  let items: { mine: boolean; stamp: string; lines: string[]; width: number; y: number }[] = [];
  const box = (x: number, y: number, w: number, h: number, r: number, color: string) => {
    paint.fillStyle = color;
    paint.beginPath();
    paint.roundRect(x, y, w, h, r);
    paint.fill();
  };
  const flush = async () => {
    if (page && next && !(await next(page + 1))) return false;
    page++;
    canvas.height = top + 16;
    paint.fillStyle = '#f1f4f7';
    paint.fillRect(0, 0, 1080, canvas.height);
    paint.textBaseline = 'middle';
    paint.font = '600 40px sans-serif';
    paint.fillStyle = '#202a35';
    paint.fillText(role, 44, 64, 850);
    paint.font = '28px sans-serif';
    paint.fillStyle = '#697684';
    paint.textAlign = 'right';
    paint.fillText('#' + page, 1036, 64);
    paint.fillStyle = '#dce3e9';
    paint.fillRect(44, 112, 992, 2);
    for (const { mine, stamp, lines, width, y } of items) {
      const name = mine ? me : role;
      const ax = mine ? 996 : 84;
      paint.save();
      paint.beginPath();
      paint.arc(ax, y + 42, 42, 0, Math.PI * 2);
      paint.clip();
      paint.fillStyle = mine ? '#286e67' : '#586995';
      paint.fillRect(ax - 42, y, 84, 84);
      if (!mine && photo) {
        const side = Math.min(photo.naturalWidth, photo.naturalHeight);
        paint.drawImage(
          photo,
          (photo.naturalWidth - side) / 2,
          (photo.naturalHeight - side) / 2,
          side,
          side,
          ax - 42,
          y,
          84,
          84,
        );
      } else {
        paint.font = '600 35px sans-serif';
        paint.textAlign = 'center';
        paint.fillStyle = 'white';
        paint.fillText(segmenter.segment(name)[Symbol.iterator]().next().value?.segment ?? '', ax, y + 43, 72);
      }
      paint.restore();
      paint.textAlign = mine ? 'right' : 'left';
      paint.fillStyle = '#657383';
      paint.font = '26px sans-serif';
      paint.fillText(name + '   ' + stamp, mine ? 930 : 150, y + 19, 770);
      const x = mine ? 930 - width : 150;
      box(x, y + 48, width, lines.length * lineHeight + 36, 30, mine ? '#c8efdf' : '#ffffff');
      paint.font = font;
      paint.textAlign = 'left';
      paint.fillStyle = '#182832';
      lines.forEach((line, index) => paint.fillText(line, x + 28, y + 92 + index * lineHeight, 720));
    }
    await call({ action: 'write', token: first.token, png: canvas.toDataURL('image/png').split(',')[1] });
    items = [];
    top = header;
    return true;
  };
  let rows = first.rows;
  while (rows?.length) {
    for (const row of rows) {
      paint.font = font;
      const lines: string[] = [];
      for (const paragraph of row.text.split(/\r\n?|\n/)) {
        let line = '';
        for (const { segment } of segmenter.segment(paragraph)) {
          if (line && paint.measureText(line + segment).width > 720) {
            lines.push(line);
            line = '';
          }
          line += segment;
        }
        lines.push(line);
      }
      const stamp = new Date(row.time).toLocaleString(undefined, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
      for (let offset = 0; offset < lines.length;) {
        if (items.length && top + 120 + (lines.length - offset) * lineHeight > limit && !(await flush())) return false;
        const part = lines.slice(offset, offset + Math.floor((limit - top - 120) / lineHeight));
        const width = 56 + Math.max(36, ...part.map((line) => Math.min(720, Math.ceil(paint.measureText(line).width))));
        items.push({ mine: row.role === 'user', stamp, lines: part, width, y: top });
        top += 120 + part.length * lineHeight;
        offset += part.length;
      }
    }
    rows = (await call({ action: 'read', token: first.token })).rows;
  }
  return items.length ? flush() : true;
}

export function ChatShareDialog({
  open,
  onOpenChange,
  id,
  role,
  title,
  avatar,
  invoke,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  id: string;
  role: string;
  title?: string;
  avatar?: string;
  invoke?: (input: unknown) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [format, setFormat] = useState<'png' | 'txt'>('png');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const waiting = useRef<(proceed: boolean) => void>(undefined);

  function proceed(value: boolean) {
    waiting.current?.(value);
    waiting.current = undefined;
    setPage(0);
  }

  useEffect(() => () => waiting.current?.(false), []);
  useEffect(() => {
    if (!open) {
      proceed(false);
      setStatus('');
    }
  }, [open, id]);

  if (!id || !invoke) return null;

  async function run(destination: 'file' | 'clipboard') {
    if (busy || !invoke) return;
    const copy = destination === 'clipboard';
    const call: Call = async (input) => {
      const result = (await invoke({ ...input, id, destination })) as Reply & { error?: string };
      if (!result || result.error) throw Error('chat-file-failed');
      return result;
    };
    setBusy(true);
    setStatus('');
    try {
      const result = await call({ action: format });
      if (result.cancelled) return;
      if (format === 'png') {
        try {
          const complete = await renderPages(
            call,
            result,
            role,
            t(($) => $['core-chat-files-me']),
            avatar,
            copy
              ? (n) =>
                  new Promise((resolve) => {
                    waiting.current = resolve;
                    setPage(n);
                  })
              : undefined,
          );
          if (!complete) return;
        } finally {
          await call({ action: 'finish', token: result.token });
        }
      }
      setStatus(copy ? t(($) => $['core-chat-files-copied']) : t(($) => $['core-chat-files-saved']));
    } catch {
      setStatus(t(($) => $['core-chat-files-share-error']));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onEscapeKeyDown={(event) => event.stopPropagation()} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(($) => $['core-chat-files-share-trigger'])}</DialogTitle>
          <DialogDescription className="truncate">{title || role}</DialogDescription>
        </DialogHeader>

        {page ? (
          <div className="flex flex-col gap-row">
            <p className="m-0 text-body text-foreground">{t(($) => $['core-chat-files-continue'])}</p>
            <Button type="button" onClick={() => proceed(true)}>
              {t(($) => $['core-chat-files-next'], { page })}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-field">
            <div
              className="grid grid-cols-2 gap-control"
              role="radiogroup"
              aria-label={t(($) => $['core-chat-files-share-trigger'])}
            >
              {(
                [
                  {
                    value: 'png' as const,
                    icon: ImageIcon,
                    label: t(($) => $['core-chat-files-picture']),
                    desc: t(($) => $['core-chat-files-picture-desc']),
                  },
                  {
                    value: 'txt' as const,
                    icon: FileText,
                    label: t(($) => $['core-chat-files-text']),
                    desc: t(($) => $['core-chat-files-text-desc']),
                  },
                ] as const
              ).map((option) => {
                const selected = format === option.value;
                const Icon = option.icon;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={busy}
                    onClick={() => {
                      setFormat(option.value);
                      setStatus('');
                    }}
                    className={cn(
                      'flex flex-col items-start gap-tight rounded-panel border p-row text-start transition-colors duration-(--motion-control) ease-(--motion-ease) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      selected
                        ? 'border-primary bg-primary/8 text-foreground ring-1 ring-primary/20'
                        : 'border-border/80 bg-card/60 text-muted-foreground hover:border-border hover:bg-accent/50 hover:text-foreground',
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-tight">
                      <Icon
                        className={cn('size-4 shrink-0', selected ? 'text-primary' : 'text-muted-foreground')}
                        aria-hidden="true"
                      />
                      {selected && <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />}
                    </div>
                    <span className="text-body font-medium text-foreground">{option.label}</span>
                    <span className="text-micro leading-snug text-muted-foreground">{option.desc}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-compact">
              <Button type="button" disabled={busy} onClick={() => run('file')} className="w-full gap-compact">
                {format === 'png' ? (
                  <FolderDown className="size-4" aria-hidden="true" />
                ) : (
                  <Download className="size-4" aria-hidden="true" />
                )}
                <span>
                  {format === 'png' ? t(($) => $['core-chat-files-save-folder']) : t(($) => $['core-chat-files-save'])}
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => run('clipboard')}
                className="w-full gap-compact"
              >
                <Copy className="size-4" aria-hidden="true" />
                <span>{t(($) => $['core-chat-files-copy'])}</span>
              </Button>
            </div>

            <p className="m-0 text-micro leading-relaxed text-muted-foreground">
              {t(($) => $['core-chat-files-share-help'])}
            </p>
          </div>
        )}

        <div role="status" className="min-h-4 text-caption text-muted-foreground">
          {page ? '' : busy ? t(($) => $['core-chat-files-working']) : status}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ChatFiles({
  id,
  sessions,
  invoke,
  refresh,
}: {
  key?: string;
  id: string;
  sessions: ExportableSession[];
  invoke?: (input: unknown) => Promise<unknown>;
  refresh?: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'main' | 'export'>('main');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  const exportable = useMemo(() => sessions.filter((item) => (item.messageCount ?? 1) > 0), [sessions]);

  if (!id || !invoke) return null;

  function openExportPicker() {
    setStatus('');
    setSelectedIds(exportable.map((item) => item.id));
    setStep('export');
  }

  function toggleSession(sessionId: string) {
    setSelectedIds((current) =>
      current.includes(sessionId) ? current.filter((item) => item !== sessionId) : [...current, sessionId],
    );
  }

  const allSelected = exportable.length > 0 && selectedIds.length === exportable.length;

  async function run(action: 'json' | 'import' | 'backup' | 'restore', extra?: Record<string, unknown>) {
    if (busy || !invoke) return;
    setBusy(true);
    setStatus('');
    try {
      const result = (await invoke({ action, id, ...extra })) as Reply & { error?: string };
      if (!result || result.error) throw Error('chat-file-failed');
      if (result.cancelled) return;
      if (action === 'import' || action === 'restore') refresh?.();
      if (action === 'json') setStep('main');
      setStatus(
        action === 'import'
          ? t(($) => $['core-chat-files-loaded'])
          : action === 'restore'
            ? t(($) => $['core-chat-files-restored'])
            : t(($) => $['core-chat-files-done']),
      );
    } catch {
      setStatus(t(($) => $['core-chat-files-error']));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setStep('main');
          setStatus('');
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="w-full gap-compact">
          <ArrowUpDown className="size-3.5" aria-hidden="true" />
          <span>{t(($) => $['core-chat-files-trigger'])}</span>
        </Button>
      </DialogTrigger>
      <DialogContent onEscapeKeyDown={(event) => event.stopPropagation()} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {step === 'export'
              ? t(($) => $['core-chat-files-select-sessions'])
              : t(($) => $['core-chat-files-trigger'])}
          </DialogTitle>
          <DialogDescription>
            {step === 'export'
              ? t(($) => $['core-chat-files-select-sessions-help'])
              : t(($) => $['core-chat-files-help'])}
          </DialogDescription>
        </DialogHeader>

        {step === 'export' ? (
          <div className="flex flex-col gap-row">
            <div className="flex items-center justify-between gap-compact">
              <span className="text-caption text-muted-foreground">
                {t(($) => $['core-chat-files-selected-count'], {
                  selected: selectedIds.length,
                  total: exportable.length,
                })}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={busy || exportable.length === 0}
                onClick={() => setSelectedIds(allSelected ? [] : exportable.map((item) => item.id))}
              >
                {allSelected
                  ? t(($) => $['core-chat-files-clear-selection'])
                  : t(($) => $['core-chat-files-select-all'])}
              </Button>
            </div>

            <div className="flex max-h-60 flex-col gap-tight overflow-y-auto rounded-panel border border-border/75 bg-surface-subtle/50 p-compact">
              {sessions.map((item) => {
                const count = item.messageCount ?? 0;
                const selectable = (item.messageCount ?? 1) > 0;
                const checked = selectedIds.includes(item.id);
                return (
                  <label
                    key={item.id}
                    className={cn(
                      'flex items-center gap-row rounded-control px-row py-compact text-body transition-colors',
                      selectable ? 'cursor-pointer hover:bg-accent/60' : 'cursor-not-allowed opacity-50',
                      checked && 'bg-primary/8',
                    )}
                  >
                    <input
                      type="checkbox"
                      className="shrink-0 accent-primary"
                      disabled={!selectable || busy}
                      checked={checked}
                      onChange={() => toggleSession(item.id)}
                    />
                    <span className="min-w-0 flex-1 truncate text-foreground">{item.title}</span>
                    <span className="shrink-0 text-micro tabular-nums text-muted-foreground">
                      {selectable
                        ? t(($) => $['core-chat-files-message-count'], { count })
                        : t(($) => $['core-chat-files-empty-session'])}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-compact">
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setStep('main')}>
                {t(($) => $['core-chat-files-back'])}
              </Button>
              <Button
                type="button"
                disabled={busy || selectedIds.length === 0}
                onClick={() => run('json', { sessionIds: selectedIds })}
                className="gap-compact"
              >
                <Download className="size-4" aria-hidden="true" />
                <span>
                  {selectedIds.length > 0
                    ? t(($) => $['core-chat-files-export-selected'], { count: selectedIds.length })
                    : t(($) => $['core-chat-files-export-none'])}
                </span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-field">
            <div className="flex flex-col gap-compact rounded-panel border border-border/75 bg-card/50 p-row">
              <h3 className="m-0 text-body font-medium text-foreground">{t(($) => $['core-chat-files-move'])}</h3>
              <p className="m-0 text-micro leading-relaxed text-muted-foreground">
                {t(($) => $['core-chat-files-move-help'])}
              </p>
              <div className="grid grid-cols-2 gap-control pt-tight">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || exportable.length === 0}
                  onClick={openExportPicker}
                  className="gap-compact"
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  <span>{t(($) => $['core-chat-files-export'])}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => run('import')}
                  className="gap-compact"
                >
                  <Upload className="size-3.5" aria-hidden="true" />
                  <span>{t(($) => $['core-chat-files-import'])}</span>
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-compact rounded-panel border border-border/75 bg-card/50 p-row">
              <h3 className="m-0 text-body font-medium text-foreground">{t(($) => $['core-chat-files-backup'])}</h3>
              <p className="m-0 text-micro leading-relaxed text-muted-foreground">
                {t(($) => $['core-chat-files-backup-help'])}
              </p>
              <div className="grid grid-cols-2 gap-control pt-tight">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => run('backup')}
                  className="gap-compact"
                >
                  <HardDriveDownload className="size-3.5" aria-hidden="true" />
                  <span>{t(($) => $['core-chat-files-create'])}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => run('restore')}
                  className="gap-compact"
                >
                  <HardDriveUpload className="size-3.5" aria-hidden="true" />
                  <span>{t(($) => $['core-chat-files-restore'])}</span>
                </Button>
              </div>
            </div>
          </div>
        )}

        <div role="status" className="min-h-4 text-caption text-muted-foreground">
          {busy ? t(($) => $['core-chat-files-working']) : status}
        </div>
      </DialogContent>
    </Dialog>
  );
}
