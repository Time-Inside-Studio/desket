import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/dialog';
import { Portrait } from './portrait';
import type { Model } from './settings-model';

type SizeModel = NonNullable<Model['petSize']>;

export function PetSize({ model, busy }: { model: SizeModel; busy: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(model.open);
  const [height, setHeight] = useState(model.height);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState('');
  const title = t(($) => $['platform-extra-size-title']);
  const save = async (scope: Parameters<SizeModel['save']>[1]) => {
    setError('');
    try {
      await model.save(height, scope);
    } catch (reason) {
      setError((reason as Error).message);
    }
  };
  return (
    <div className="mb-field flex flex-wrap items-center gap-control">
      <Button type="button" variant="outline" disabled={busy || model.locked} onClick={model.edit}>
        {title}
      </Button>
      {model.locked && (
        <span className="text-caption text-muted-foreground">{t(($) => $['platform-extra-size-locked'])}</span>
      )}
      <Dialog
        open={open && !model.locked}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription aria-live="polite">
              {choosing
                ? t(($) => $['platform-extra-size-choose'])
                : t(($) => $['platform-extra-size-preview'], { name: model.name })}
            </DialogDescription>
          </DialogHeader>
          <div
            aria-hidden="true"
            className="flex h-[min(28vh,210px)] items-end justify-center rounded-panel border border-border bg-muted p-inset"
          >
            <div
              className="grid grid-rows-1 place-items-end justify-items-center"
              style={{ height: (height / model.max) * 100 + '%', aspectRatio: '1' }}
            >
              <Portrait item={model} preview />
            </div>
          </div>
          <label className="grid gap-control">
            <span className="flex justify-between gap-control">
              {t(($) => $['core-settings-field-height'])}
              <span className="font-semibold tabular-nums">{height}</span>
            </span>
            {!choosing && (
              <input
                type="range"
                className="h-9 w-full cursor-pointer accent-primary"
                min={model.min}
                max={model.max}
                value={height}
                onChange={(event) => setHeight(event.currentTarget.valueAsNumber)}
              />
            )}
          </label>
          {choosing && (
            <div className="grid gap-control">
              <Button type="button" disabled={busy} variant="outline" onClick={() => save('all')}>
                {t(($) => $['platform-extra-size-all'])}
              </Button>
              {model.grouped && (
                <Button type="button" disabled={busy} variant="outline" onClick={() => save('collection')}>
                  {t(($) => $['platform-extra-size-collection'])}
                </Button>
              )}
              <Button type="button" disabled={busy} onClick={() => save('role')}>
                {t(($) => $['platform-extra-size-role'])}
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            {choosing ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setChoosing(false);
                  setError('');
                }}
              >
                {t(($) => $['platform-extra-size-back'])}
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={() => setHeight(model.standard)}>
                  {t(($) => $['platform-extra-size-reset'])}
                </Button>
                <Button type="button" onClick={() => setChoosing(true)}>
                  {t(($) => $['core-common-save'])}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
