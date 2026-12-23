import { useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Button } from '../../shared/ui/button';
import { IconTooltipButton } from '../../shared/ui/tooltip';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '../../shared/ui/dialog';
import { Input } from '../../shared/ui/input';
import { NativeSelect } from '../../shared/ui/native-select';
import { Textarea } from '../../shared/ui/textarea';
import type { EditorLabels } from './character-editor-translation';
import type { Palette, Motion } from './character-editor-canvas';

export type Choice = { id: string; name: string; description?: string; restricted?: boolean };
export type PropertyTarget = 'pose' | 'outfit' | 'layer' | 'motion' | 'duplicate' | 'addPart';

export function EditorProperties({
  target,
  labels,
  palette,
  slot,
  title,
  pose,
  outfit,
  outfits,
  motion,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  target: PropertyTarget;
  labels: EditorLabels;
  palette: Palette;
  slot: string;
  title: string;
  pose: Choice;
  outfit: Choice & { isDefault: boolean };
  outfits: Choice[];
  motion: Motion;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (options: Record<string, unknown>) => void;
}) {
  const [kind, setKind] = useState('part');
  const extra = palette.extras[slot];
  const layer = palette.layers[palette.slots[slot]];
  const adding = target === 'addPart';
  const copying = target === 'duplicate';
  const accessory = target === 'layer' && extra && extra.kind !== 'part';
  const [compatible, setCompatible] = useState<string[] | null>(extra?.outfits ?? null);
  const original = {
    pose,
    outfit,
    layer: { name: title, description: layer?.description, restricted: layer?.restricted },
    motion: palette.motions[motion] || { name: title, description: '' },
    duplicate: { ...outfit, name: '' },
    addPart: { name: '', description: '', restricted: outfit.restricted },
  }[target];
  const canRestrict =
    target === 'outfit' || copying || adding || (target === 'layer' && (slot !== 'body' || layer.restricted));
  const [restricted, setRestricted] = useState('restricted' in original && !!original.restricted);
  const fixed = (target === 'outfit' && outfit.isDefault) || ((copying || adding) && outfit.restricted);
  const id = palette.slots[slot];
  const stableId = accessory ? slot.slice(slot.indexOf(':') + 1) : { pose: pose.id, outfit: outfit.id, motion }[target];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="character-editor-dialog max-h-[90dvh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{labels[target]}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-panel text-body [&_label]:grid [&_label]:gap-compact [&_label:has(input[type=checkbox])]:flex [&_label:has(input[type=checkbox])]:cursor-pointer [&_label:has(input[type=checkbox])]:items-center"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            onSubmit({
              operation: adding ? 'add' : copying ? 'duplicate' : 'properties',
              kind: adding ? kind : target,
              slot,
              id,
              motion,
              name: fields.get('name'),
              description: fields.get('description'),
              key: fields.get('key'),
              order: Number(fields.get('order')),
              restricted,
              outfits: compatible,
              default: fields.has('default'),
            });
          }}
        >
          {adding && (
            <label>
              {labels.kind}
              <NativeSelect value={kind} onChange={(event) => setKind(event.target.value)}>
                {(['part', 'headwear', 'waist'] as const).map((key) => (
                  <option key={key} value={key}>
                    {labels[key]}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          <label>
            {labels.label}
            <Input name="name" defaultValue={original.name} maxLength={60} required />
          </label>
          {stableId && (
            <label>
              {labels.keyName}
              <Input readOnly value={stableId} />
            </label>
          )}
          {(copying || (adding && kind !== 'part')) && (
            <label>
              {labels.keyName}
              <Input name="key" placeholder={labels.autoId} maxLength={60} pattern="[a-z][a-z0-9\x2d]*" />
            </label>
          )}
          <label>
            {labels.notes}
            <Textarea name="description" defaultValue={original.description} rows={2} maxLength={240} />
          </label>
          {target === 'layer' && (
            <label>
              {labels.order}
              <Input
                type="number"
                name="order"
                min={-100000}
                max={100000}
                step="any"
                defaultValue={layer.order}
                required
              />
            </label>
          )}
          {canRestrict && (
            <label>
              <Input
                type="checkbox"
                checked={restricted}
                disabled={fixed}
                onChange={(event) => setRestricted(event.target.checked)}
              />
              {labels.restricted}
            </label>
          )}
          {accessory && (
            <>
              <label>
                <Input type="checkbox" name="default" defaultChecked={extra.default} />
                {labels.defaultWear}
              </label>
              <fieldset className="flex flex-wrap gap-field">
                <legend className="pb-compact">{labels.compatible}</legend>
                <label>
                  <Input
                    type="checkbox"
                    checked={!compatible}
                    onChange={(event) => setCompatible(event.target.checked ? null : [outfit.id])}
                  />
                  {labels.all}
                </label>
                {compatible &&
                  outfits.map((item) => (
                    <label key={item.id}>
                      <Input
                        type="checkbox"
                        checked={compatible.includes(item.id)}
                        onChange={(event) =>
                          setCompatible(
                            event.target.checked
                              ? [...compatible, item.id]
                              : compatible.filter((key) => key !== item.id),
                          )
                        }
                      />
                      {item.name}
                    </label>
                  ))}
              </fieldset>
            </>
          )}
          {error && (
            <p className="character-editor-error wrap-anywhere text-destructive" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            {target === 'layer' && (extra || slot === 'shoes') && (
              <IconTooltipButton
                variant="ghost"
                size="icon"
                tooltip={labels.removePart}
                ariaLabel={labels.removePart}
                type="button"
                disabled={busy}
                onClick={() => onSubmit({ operation: 'detach', slot, id })}
              >
                <Trash2 />
              </IconTooltipButton>
            )}
            <Button variant="outline" type="button" disabled={busy} onClick={onClose}>
              {labels.cancel}
            </Button>
            <Button type="submit" disabled={busy || (accessory && compatible?.length === 0)}>
              {adding && <ImagePlus />}
              {adding ? labels.choose : labels.apply}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
