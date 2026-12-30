import { useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { Select as SelectPrimitive } from 'radix-ui';
import { SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';
import { cn } from './utils';

// Controller writes to value and selectedIndex bypass DOM events and attribute observers.
function observeSelection(element: HTMLSelectElement, sync: () => void, refresh: () => void) {
  const keys = ['value', 'selectedIndex'] as const;
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, key)!;
    Object.defineProperty(element, key, {
      ...descriptor,
      set(value) {
        descriptor.set!.call(element, value);
        sync();
      },
    });
  }
  const observer = new MutationObserver(refresh);
  observer.observe(element, {
    subtree: true,
    childList: true,
    characterData: true,
    attributeFilter: ['disabled', 'hidden', 'label', 'selected', 'title', 'value'],
  });
  const form = element.form;
  const reset = () => queueMicrotask(sync);
  form?.addEventListener('reset', reset);
  element.addEventListener('change', sync);
  return () => {
    observer.disconnect();
    form?.removeEventListener('reset', reset);
    element.removeEventListener('change', sync);
    for (const key of keys) Reflect.deleteProperty(element, key);
  };
}

type Option = Pick<HTMLOptionElement, 'value' | 'label' | 'disabled' | 'hidden' | 'title'>;
type WindowSelectProps = Omit<ComponentProps<'select'>, 'multiple' | 'size'> & { fieldClassName?: string };

/** Shared picker for windows whose controllers populate options and read native form fields. */
export function WindowSelect({ ref, children, className, fieldClassName, ...props }: WindowSelectProps) {
  const field = useRef<HTMLSelectElement>(null);
  useImperativeHandle(ref, () => field.current!, []);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [options, setOptions] = useState<Option[]>([]);
  const [selected, setSelected] = useState(-1);
  const [disabled, setDisabled] = useState(false);

  useLayoutEffect(() => {
    const element = field.current!;
    setContainer(element.closest<HTMLElement>('[data-ui-theme]'));
    const sync = () => setSelected(element.selectedIndex);
    function refresh() {
      sync();
      setDisabled(element.disabled);
      const next = Array.from(element.options, ({ value, label, disabled, hidden, title }) => ({
        value,
        label,
        disabled,
        hidden,
        title,
      }));
      setOptions((previous) => {
        if (previous.length !== next.length) return next;
        const unchanged = previous.every((option, i) => {
          const item = next[i];
          return (
            option.value === item.value &&
            option.label === item.label &&
            option.disabled === item.disabled &&
            option.hidden === item.hidden &&
            option.title === item.title
          );
        });
        return unchanged ? previous : next;
      });
    }
    refresh();
    return observeSelection(element, sync, refresh);
  }, []);

  // React updates option.selected directly on controlled fields.
  useLayoutEffect(() => {
    setSelected(field.current!.selectedIndex);
  }, [props.value, children]);

  function choose(key: string) {
    const element = field.current!;
    const index = options.findIndex((item) => 'option:' + item.value === key);
    const option = element.options[index];
    if (!option || option.disabled || option.hidden || element.disabled || option.selected) return;
    if (option.value !== options[index].value) return;
    element.selectedIndex = index;
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    setSelected(element.selectedIndex);
  }

  const current = options[selected];
  // The existing select owns form submission and change events. A second Radix
  // bubble input would notify form controllers twice. Prefixes support value="".
  return (
    <>
      <SelectPrimitive.unstable_Provider
        value={current ? 'option:' + current.value : ''}
        disabled={disabled || options.every((option) => option.hidden)}
        onValueChange={choose}
      >
        <SelectTrigger
          id={props.id && props.id + '-trigger'}
          aria-label={props['aria-label']}
          aria-labelledby={props['aria-labelledby']}
          aria-describedby={props['aria-describedby']}
          title={props.title || current?.title || current?.label}
          className={cn('min-w-0 max-w-full text-start font-normal shadow-control', className)}
        >
          <SelectValue>
            <span className="truncate">{current?.label || '—'}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent container={container} className="max-w-(--radix-select-content-available-width)">
          {options.map((option) =>
            option.hidden ? null : (
              <SelectItem
                key={option.value}
                value={'option:' + option.value}
                title={option.title}
                disabled={option.disabled}
              >
                {option.label}
              </SelectItem>
            ),
          )}
        </SelectContent>
      </SelectPrimitive.unstable_Provider>
      <select
        {...props}
        ref={field}
        className={fieldClassName}
        data-slot="window-field"
        hidden
        aria-hidden="true"
        tabIndex={-1}
      >
        {children}
      </select>
    </>
  );
}
