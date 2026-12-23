import {
  Fragment,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type SyntheticEvent,
} from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  Copy,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { localizedGraphName } from '../shared/graph-display.mts';
import { useGraphText } from '../shared/graph-text';
import { Action, Button } from '../shared/ui/button';
import { IconTooltipButton } from '../shared/ui/tooltip';
import { Collapsible } from '../shared/ui/collapsible';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../shared/ui/dialog';
import { Input, SearchInput } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { NativeSelect } from '../shared/ui/native-select';
import { ScrollArea } from '../shared/ui/scroll-area';
import { NativeSwitch } from '../shared/ui/switch';
import { Textarea } from '../shared/ui/textarea';
import { cn } from '../shared/ui/utils';
import { graphStore, type GraphEditorField, type GraphPickerPerson } from './graph-state';

const EditField = memo(function EditField({ field }: { field: GraphEditorField }) {
  const text = useGraphText();
  const { i18n } = useTranslation();
  const values = field.labelNames
    ? Object.fromEntries(
        Object.entries(field.labelNames).map(([key, item]) => [key, localizedGraphName(item, i18n.language)]),
      )
    : field.labelValues;
  const props = {
    defaultValue: field.value,
    maxLength: field.max,
    required: field.required,
    'data-direction': field.direction,
    onInput: (event: SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      field.change(event.currentTarget.value);
    },
  };

  return (
    <Label className="edit-field flex flex-col items-stretch gap-compact text-caption leading-snug text-foreground">
      <span>{text(field.labelKey || field.label, values)}</span>
      {field.multiline ? (
        <Textarea {...props} rows={3} className="min-h-[82px] text-body" />
      ) : (
        <Input {...props} className="h-9 text-body" />
      )}
    </Label>
  );
});

const PersonCombobox = memo(function PersonCombobox({
  label,
  value,
  excludeId,
  people,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  excludeId?: string;
  people: GraphPickerPerson[];
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const text = useGraphText();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = people.find((p) => p.id === value);
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return people.filter((p) => !q || p.name.toLocaleLowerCase().includes(q));
  }, [people, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    searchRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative flex min-w-0 flex-1 flex-col gap-compact">
      <span className="text-caption font-medium text-muted-foreground">{label}</span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-expanded={open}
        className="h-9 w-full justify-between gap-control px-row font-normal"
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="flex min-w-0 items-center gap-control">
          {selected ? (
            <img
              src={selected.avatar}
              alt=""
              className={cn(
                'size-5 shrink-0 rounded-full object-cover ring-1',
                selected.installed ? 'ring-primary/50' : 'ring-border',
              )}
            />
          ) : null}
          <span className="truncate text-body text-foreground">{selected?.name || value}</span>
        </span>
        <ChevronDown
          className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </Button>

      {open ? (
        <div className="absolute top-[calc(100%+4px)] left-0 z-30 flex w-full min-w-[210px] flex-col overflow-hidden rounded-panel border border-border bg-popover shadow-floating">
          <SearchInput
            wrapperClassName="border-b border-border"
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={text(($) => $['graph-search-person-placeholder'])}
            className="rounded-none border-0 bg-transparent text-caption text-foreground outline-none placeholder:text-muted-foreground"
          />
          <ScrollArea className="max-h-52" viewport={{ className: 'p-tight overscroll-contain' }}>
            <div className="flex flex-col gap-0.5">
              {filtered.map((person) => {
                const isSelected = person.id === value;
                const isSameAsOther = person.id === excludeId;
                return (
                  <Action
                    key={person.id}
                    type="button"
                    disabled={isSameAsOther}
                    className={cn(
                      'flex w-full items-center gap-control rounded-control px-control py-compact text-left text-caption transition-colors',
                      isSelected ? 'bg-selection font-medium text-primary' : 'text-foreground hover:bg-accent',
                      isSameAsOther && 'opacity-40',
                    )}
                    onClick={() => {
                      setOpen(false);
                      onChange(person.id);
                    }}
                  >
                    <img
                      src={person.avatar}
                      alt=""
                      className="size-5 shrink-0 rounded-full object-cover ring-1 ring-border"
                    />
                    <span className="min-w-0 flex-1 truncate">{person.name}</span>
                    {isSelected ? <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" /> : null}
                  </Action>
                );
              })}
              {filtered.length === 0 ? (
                <p className="m-0 px-control py-field text-center text-caption text-muted-foreground">
                  {text(($) => $['graph-no-matching-people'])}
                </p>
              ) : null}
            </div>
          </ScrollArea>
        </div>
      ) : null}
    </div>
  );
});

const CopyButton = memo(function CopyButton({ value }: { value: string }) {
  const text = useGraphText();
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <Button type="button" variant="ghost" size="xs" onClick={handleCopy}>
      {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
      {text(copied ? ($) => $['graph-copied'] : ($) => $['graph-copy-json'])}
    </Button>
  );
});

export const GraphModals = memo(function GraphModals({
  onChangePair,
  onSwapPair,
  onSaveDraft,
  onCancelDraft,
  onRestoreOriginal,
  onCloseReview,
  onResolveChoice,
}: {
  onChangePair: (a: string, b: string) => void;
  onSwapPair: () => void;
  onSaveDraft: () => void;
  onCancelDraft: () => void;
  onRestoreOriginal: () => void;
  onCloseReview: () => void;
  onResolveChoice: (answer: 'cancel' | 'discard' | 'save') => void;
}) {
  const text = useGraphText();
  const profile = graphStore.profileEditor.useSnapshot();
  const relation = graphStore.relationEditor.useSnapshot();
  const review = graphStore.reviewModal.useSnapshot();
  const choice = graphStore.choiceModal.useSnapshot();
  const additionsRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!profile?.focus) return;
    const target = additionsRef.current?.querySelector<HTMLTextAreaElement>(
      `[data-addition="${CSS.escape(profile.focus)}"] textarea`,
    );
    target?.focus();
  }, [profile?.focus]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSaveDraft();
  };

  return (
    <>
      {/* Relation Editor Dialog */}
      <Dialog
        open={!!relation}
        onOpenChange={(open) => {
          if (!open) onCancelDraft();
        }}
      >
        <DialogContent
          className="sm:max-w-[700px]"
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            onCancelDraft();
          }}
          onPointerDownOutside={(event) => {
            if (relation?.dirty) event.preventDefault();
          }}
          footer={
            relation ? (
              <div className="flex flex-wrap items-center justify-end gap-control">
                <span className="mr-auto text-caption font-medium text-muted-foreground" role="status">
                  {text(relation.dirty ? ($) => $['graph-unsaved-changes'] : ($) => $['graph-no-changes'])}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  disabled={relation.saving || !relation.canRestore}
                  onClick={onRestoreOriginal}
                >
                  <RotateCcw data-icon="inline-start" />
                  {text(($) => $['graph-restore-original-remove-local-addition'])}
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  type="submit"
                  form="relation-form"
                  disabled={relation.saving || !relation.canSave}
                >
                  <Save data-icon="inline-start" />
                  {text(($) => $['graph-save-relationship'])}
                </Button>
              </div>
            ) : null
          }
        >
          <DialogHeader>
            <DialogTitle>{text(($) => $['graph-edit-relationship'])}</DialogTitle>
            <DialogDescription>
              {text(
                ($) =>
                  $[
                    'graph-enter-each-person-s-attitude-separately-an-empty-field-does-not-imply-neutrality-save-or-cancel-field-changes-before-choosing-different-people-original-material-and-sources-remain-available-for-comparison'
                  ],
              )}
            </DialogDescription>
          </DialogHeader>

          {relation ? (
            <form id="relation-form" onSubmit={handleSubmit} className="flex flex-col gap-panel">
              <div className="flex flex-wrap items-end gap-control rounded-panel border border-border bg-surface-subtle p-field">
                <PersonCombobox
                  label={text(($) => $['graph-person-a'])}
                  value={relation.personA}
                  excludeId={relation.personB}
                  people={relation.people}
                  disabled={relation.saving}
                  onChange={(nextA) => onChangePair(nextA, relation.personB)}
                />
                <IconTooltipButton
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={relation.saving}
                  className="mb-0.5 shrink-0 text-muted-foreground hover:text-foreground"
                  tooltip={text(($) => $['graph-swap-people'])}
                  ariaLabel={text(($) => $['graph-swap-people'])}
                  onClick={onSwapPair}
                >
                  <ArrowLeftRight className="size-4" aria-hidden="true" />
                </IconTooltipButton>
                <PersonCombobox
                  label={text(($) => $['graph-person-b'])}
                  value={relation.personB}
                  excludeId={relation.personA}
                  people={relation.people}
                  disabled={relation.saving}
                  onChange={(nextB) => onChangePair(relation.personA, nextB)}
                />
              </div>

              <div id="relation-fields" className="flex flex-col gap-3.5">
                <Fragment key={relation.version}>
                  {relation.fields.map((field) => (
                    <EditField key={field.id} field={field} />
                  ))}
                  <Label className="flex cursor-pointer items-center justify-between gap-field rounded-control border border-border bg-surface-subtle px-field py-row text-caption font-normal text-foreground">
                    <span>{text(($) => $['graph-this-relationship-and-its-attitudes-contain-spoilers'])}</span>
                    <NativeSwitch
                      id="relation-spoiler"
                      checked={relation.spoiler.value}
                      disabled={relation.spoiler.disabled}
                      onChange={(event) => relation.spoiler.change(event.currentTarget.checked)}
                    />
                  </Label>
                </Fragment>
              </div>

              {relation.error ? (
                <p
                  id="relation-error"
                  className="m-0 rounded-control border border-destructive bg-destructive-soft px-field py-row text-caption leading-relaxed whitespace-pre-wrap text-destructive"
                  role="alert"
                >
                  {relation.error}
                </p>
              ) : null}
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Profile Editor Dialog */}
      <Dialog
        open={!!profile}
        onOpenChange={(open) => {
          if (!open) onCancelDraft();
        }}
      >
        <DialogContent
          className="sm:max-w-[740px]"
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            onCancelDraft();
          }}
          onPointerDownOutside={(event) => {
            if (profile?.dirty) event.preventDefault();
          }}
          footer={
            profile ? (
              <div className="flex flex-wrap items-center justify-end gap-control">
                <span className="mr-auto text-caption font-medium text-muted-foreground" role="status">
                  {text(profile.dirty ? ($) => $['graph-unsaved-changes'] : ($) => $['graph-no-changes'])}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  disabled={profile.saving || !profile.canRestore}
                  onClick={onRestoreOriginal}
                >
                  <RotateCcw data-icon="inline-start" />
                  {text(($) => $['graph-restore-pack-data'])}
                </Button>
                <Button variant="default" size="sm" type="submit" form="profile-form" disabled={profile.saving}>
                  <Save data-icon="inline-start" />
                  {text(($) => $['graph-save-information'])}
                </Button>
              </div>
            ) : null
          }
        >
          <DialogHeader>
            <DialogTitle>{profile?.title || text(($) => $['graph-edit-character-information'])}</DialogTitle>
            <DialogDescription>
              {text(
                ($) =>
                  $[
                    'graph-local-edits-are-used-only-in-the-relationship-graph-the-character-pack-s-original-text-remains-available-for-comparison-change-ai-dialogue-settings-in-character-settings'
                  ],
              )}
            </DialogDescription>
          </DialogHeader>

          {profile ? (
            <form id="profile-form" onSubmit={handleSubmit} className="flex flex-col gap-section">
              <Fragment key={profile.version}>
                <div className="flex flex-col gap-3.5">
                  {profile.fields.map((field) => (
                    <EditField key={field.id} field={field} />
                  ))}
                </div>

                <section className="flex flex-col gap-field border-t border-border pt-panel">
                  <div className="flex items-center justify-between gap-control">
                    <h3 className="m-0 text-caption font-semibold text-muted-foreground">
                      {text(($) => $['graph-add-personal-information'])}
                    </h3>
                    <Button
                      id="editor-add"
                      variant="outline"
                      size="xs"
                      type="button"
                      disabled={profile.additions.length >= 100}
                      onClick={profile.add}
                    >
                      <Plus data-icon="inline-start" />
                      {text(($) => $['graph-add-information'])}
                    </Button>
                  </div>
                  <div ref={additionsRef} className="flex flex-col gap-field">
                    {profile.additions.map((item) => (
                      <div
                        key={item.id}
                        className="edit-card flex flex-col gap-field rounded-panel border border-border bg-surface-subtle p-3.5"
                        data-addition={item.id}
                      >
                        <div className="flex items-center justify-between gap-control">
                          <NativeSelect
                            aria-label={text(($) => $['graph-information-category'])}
                            defaultValue={item.kind}
                            className="h-8 flex-1 text-caption"
                            onChange={(event) => item.change(event.currentTarget.value)}
                          >
                            {Object.entries(profile.kinds).map(([id, label]) => (
                              <option key={id} value={id}>
                                {text(label)}
                              </option>
                            ))}
                          </NativeSelect>
                          <Button
                            variant="ghost"
                            size="xs"
                            type="button"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={item.remove}
                          >
                            <Trash2 data-icon="inline-start" />
                            {text(($) => $['graph-remove-entry'])}
                          </Button>
                        </div>
                        {item.fields.map((field) => (
                          <EditField key={field.id} field={field} />
                        ))}
                      </div>
                    ))}
                  </div>
                </section>

                {profile.originals.length > 0 ? (
                  <section className="flex flex-col gap-row border-t border-border pt-panel">
                    <h3 className="m-0 text-caption font-semibold text-muted-foreground">
                      {text(($) => $['graph-edit-pack-entries'])}
                    </h3>
                    <p className="m-0 text-caption leading-relaxed text-muted-foreground">
                      {text(
                        ($) =>
                          $[
                            'graph-expand-an-entry-to-edit-or-hide-it-original-text-sources-and-story-conditions-are-retained'
                          ],
                      )}
                    </p>
                    <div className="flex flex-col gap-control">
                      {profile.originals.map((item) => (
                        <Collapsible
                          key={item.id}
                          className="edit-card rounded-panel border border-border bg-card px-field py-compact"
                          data-original={item.id}
                          label={<span className="text-caption font-medium text-foreground">{item.heading}</span>}
                        >
                          <div className="flex flex-col gap-field border-t border-border pt-field">
                            <p className="original-text m-0 rounded-control border border-border bg-surface-subtle px-field py-control text-caption leading-relaxed whitespace-pre-wrap text-muted-foreground select-text">
                              <strong className="mr-compact font-medium text-foreground">
                                {text(($) => $['graph-original-pack-text'])}
                              </strong>
                              {item.text}
                            </p>
                            {item.conditions.length > 0 ? (
                              <div className="flex flex-col gap-compact">
                                {item.conditions.map((conditionText) => (
                                  <p
                                    className="condition m-0 rounded-control border border-border bg-surface-subtle px-row py-compact text-micro leading-relaxed text-muted-foreground"
                                    key={conditionText}
                                  >
                                    {conditionText}
                                  </p>
                                ))}
                              </div>
                            ) : null}
                            <p className="source m-0 text-micro leading-relaxed text-muted-foreground">
                              {item.source}
                            </p>
                            <Label className="flex cursor-pointer items-center justify-between gap-control text-caption font-normal text-foreground">
                              <span>{text(($) => $['graph-hide-this-entry-in-the-current-details'])}</span>
                              <NativeSwitch
                                defaultChecked={item.hidden.value}
                                onChange={(event) => item.hidden.change(event.currentTarget.checked)}
                              />
                            </Label>
                            <EditField field={item.field} />
                          </div>
                        </Collapsible>
                      ))}
                    </div>
                  </section>
                ) : null}

                {profile.stale > 0 ? (
                  <div
                    role="status"
                    className="flex items-start gap-control rounded-control border border-warning/35 bg-warning-soft px-field py-control text-caption leading-relaxed text-foreground"
                  >
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                    <span>
                      {text(
                        ($) =>
                          $[
                            'graph-old-revisions-need-review-and-will-be-kept-when-saving-leave-the-editor-to-review-them-from-the-top-of-the-page'
                          ],
                        { count: profile.stale },
                      )}
                    </span>
                  </div>
                ) : null}
              </Fragment>

              {profile.error ? (
                <p
                  id="editor-error"
                  className="m-0 rounded-control border border-destructive bg-destructive-soft px-field py-row text-caption leading-relaxed whitespace-pre-wrap text-destructive"
                  role="alert"
                >
                  {profile.error}
                </p>
              ) : null}
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Pending Review Dialog */}
      <Dialog
        open={review.open}
        onOpenChange={(open) => {
          if (!open) onCloseReview();
        }}
      >
        <DialogContent className="sm:max-w-[700px]">
          <DialogHeader>
            <DialogTitle>{text(($) => $['graph-local-edits-awaiting-review'])}</DialogTitle>
            <DialogDescription>
              {text(
                ($) =>
                  $[
                    'graph-when-an-identity-or-original-text-changes-old-revisions-remain-on-this-device-the-following-edits-have-not-been-applied-to-the-current-data-and-can-be-copied-clearing-removes-only-the-selected-person-s-or-pair-s-local-edits'
                  ],
              )}
            </DialogDescription>
          </DialogHeader>

          <div id="review-content" className="flex flex-col gap-3.5">
            {review.rows.map((item) => (
              <section
                className="flex flex-col gap-row rounded-panel border border-border bg-surface-subtle p-panel"
                key={item.id}
              >
                <div className="flex items-center justify-between gap-control">
                  <h3 className="m-0 text-body font-semibold text-foreground">{item.heading}</h3>
                  <CopyButton value={item.json} />
                </div>
                <p className="m-0 rounded-control border border-warning/35 bg-warning-soft px-field py-control text-caption leading-relaxed text-foreground">
                  {item.reason}
                </p>
                <Textarea
                  readOnly
                  rows={7}
                  value={item.json}
                  className="min-h-[144px] bg-card font-mono text-caption leading-relaxed"
                  aria-label={text(($) => $['graph-edits-awaiting-review-copyable'])}
                />
                <Button variant="outline" size="sm" type="button" className="self-start" onClick={item.remove}>
                  <Trash2 data-icon="inline-start" />
                  {text(item.button)}
                </Button>
              </section>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Unsaved Draft / Confirmation Dialog */}
      <Dialog
        open={!!choice}
        onOpenChange={(open) => {
          if (!open) onResolveChoice('cancel');
        }}
      >
        <DialogContent
          className="sm:max-w-[440px]"
          showCloseButton={false}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            onResolveChoice('cancel');
          }}
          footer={
            choice ? (
              <div className="flex flex-wrap items-center justify-end gap-control">
                <Button variant="ghost" size="sm" type="button" onClick={() => onResolveChoice('cancel')}>
                  {text(choice.cancelLabel)}
                </Button>
                <Button variant="outline" size="sm" type="button" onClick={() => onResolveChoice('discard')}>
                  {text(choice.discardLabel)}
                </Button>
                {choice.showSave ? (
                  <Button variant="default" size="sm" type="button" onClick={() => onResolveChoice('save')}>
                    <Save data-icon="inline-start" />
                    {text(($) => $['graph-save-and-continue'])}
                  </Button>
                ) : null}
              </div>
            ) : null
          }
        >
          {choice ? (
            <div className="flex items-start gap-field">
              <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning">
                <AlertTriangle className="size-4" aria-hidden="true" />
              </div>
              <div className="flex min-w-0 flex-col gap-compact">
                <DialogTitle className="text-reading">{choice.title}</DialogTitle>
                <DialogDescription>{choice.text}</DialogDescription>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
});
