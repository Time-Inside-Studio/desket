import { X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { IconTooltipButton } from './tooltip';
import { guidePosition } from './guide-position';

interface SpotlightProps {
  key?: string;
  id: string;
  target: string;
  title: string;
  children: ReactNode;
  onDismiss: () => void;
}

// Keep the portal inside the active dialog's focus scope. A background page must
// never place its guide over a confirmation, popup or the startup screen.
function findTarget(selector: string) {
  const dialog = Array.from(document.querySelectorAll('[role=dialog], [role=alertdialog]')).at(-1);
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    if (dialog && !dialog.contains(element)) continue;
    if (element.closest('[inert], [hidden], [aria-hidden=true], [data-state=closed][role=dialog]')) continue;
    if (element.getClientRects().length && getComputedStyle(element).visibility === 'visible') return element;
  }
  return null;
}

export function Spotlight({ id, target, title, children, onDismiss }: SpotlightProps) {
  const { t } = useTranslation();
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [editing, setEditing] = useState(false);
  const anchor = editing ? null : element;
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const description = useId();
  const dismiss = useRef(onDismiss);
  const reposition = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    dismiss.current = onDismiss;
  });
  useLayoutEffect(() => {
    if (editing) return;
    const resolve = () => {
      setElement(findTarget(target));
      reposition.current?.();
    };
    resolve();
    const observer = new MutationObserver(resolve);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributeFilter: ['hidden', 'inert', 'aria-hidden', 'data-state'],
    });
    window.addEventListener('resize', resolve);
    return () => {
      window.removeEventListener('resize', resolve);
      observer.disconnect();
    };
  }, [target, editing]);

  useLayoutEffect(() => {
    const layer = root.current,
      box = content.current;
    if (!anchor || !box || !layer) return;
    const card = box.closest('aside')!;
    const ring = layer.querySelector<HTMLElement>('[data-guide-ring]')!;
    const arrow = layer.querySelector<HTMLElement>('[data-guide-arrow]')!;
    const measure = () => {
      const rect = anchor.getBoundingClientRect();
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const position = guidePosition(rect, { width: box.offsetWidth, height: box.offsetHeight }, viewport);
      if (!position) {
        layer.style.visibility = 'hidden';
        return;
      }
      // Dialog centering transforms establish a containing block for fixed children.
      const origin = layer.getBoundingClientRect();
      const { ring: hole, card: placement, side, arrow: offset } = position;
      const px = (n: number) => n + 'px';
      const x = hole.left - origin.left,
        y = hole.top - origin.top;
      Object.assign(ring.style, { left: px(x), top: px(y), width: px(hole.width), height: px(hole.height) });
      Object.assign(card.style, {
        left: px(placement.left - origin.left),
        top: px(placement.top - origin.top),
        maxHeight: px(placement.maxHeight),
      });
      const vertical = side === 'top' || side === 'bottom';
      arrow.style.left = vertical ? px(offset) : side === 'left' ? '100%' : '0';
      arrow.style.top = vertical ? (side === 'top' ? '100%' : '0') : px(offset);
      arrow.dataset.side = side;
      layer.style.visibility = 'visible';
    };
    const keydown = (event: KeyboardEvent) => {
      if (layer.hidden || event.isComposing || event.defaultPrevented || layer.style.visibility !== 'visible') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        dismiss.current();
      } else if (event.key === 'Tab') {
        // Native tab order would move behind the mask. Only cycle through the
        // highlighted controls and the callout, including its close button.
        const selector = 'button:enabled,input:enabled,textarea:enabled,a[href],[tabindex="0"]';
        const controls = [
          anchor,
          ...anchor.querySelectorAll<HTMLElement>(selector),
          ...box.querySelectorAll<HTMLElement>(selector),
        ].filter((item) => item.matches(selector) && item.getClientRects().length);
        if (!controls.length) return;
        const index = controls.indexOf(document.activeElement as HTMLElement);
        const next =
          index < 0
            ? event.shiftKey
              ? controls.length - 1
              : 0
            : (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
        event.preventDefault();
        controls[next]?.focus();
      }
    };
    reposition.current = measure;
    const previous = anchor.getAttribute('aria-describedby');
    anchor.setAttribute('aria-describedby', [previous, description].filter(Boolean).join(' '));
    anchor.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    layer.hidden = false;
    measure();
    // Let people keep filling out the form once they start using the highlighted field.
    const startEditing = () => setEditing(true);
    anchor.addEventListener('input', startEditing);
    const resize = new ResizeObserver(measure);
    resize.observe(anchor);
    resize.observe(box);
    resize.observe(document.body);
    const intersection = new IntersectionObserver(([entry]) => {
      if (entry) layer.hidden = !entry.isIntersecting;
    });
    intersection.observe(anchor);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('animationend', measure, true);
    window.addEventListener('transitionend', measure, true);
    window.addEventListener('keydown', keydown, true);
    return () => {
      reposition.current = null;
      anchor.removeEventListener('input', startEditing);
      resize.disconnect();
      intersection.disconnect();
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('animationend', measure, true);
      window.removeEventListener('transitionend', measure, true);
      window.removeEventListener('keydown', keydown, true);
      if (previous) anchor.setAttribute('aria-describedby', previous);
      else anchor.removeAttribute('aria-describedby');
      if (layer.contains(document.activeElement)) anchor.focus({ preventScroll: true });
    };
  }, [anchor, description]);

  if (!anchor) return null;
  return createPortal(
    <div
      ref={root}
      data-guide={id}
      className="pointer-events-none fixed top-0 left-0 z-[80] size-0"
      style={{ visibility: 'hidden' }}
    >
      <div
        data-guide-ring
        aria-hidden="true"
        className="absolute rounded-xl border-2 border-white shadow-[0_0_0_3px_var(--primary),0_0_0_200vmax_rgb(3_7_18/0.61)]"
      >
        {/* Four surfaces leave the actual control available for normal pointer input. */}
        <div
          onClick={onDismiss}
          className="pointer-events-auto absolute bottom-full -left-[100vw] h-screen w-[200vw]"
        />
        <div onClick={onDismiss} className="pointer-events-auto absolute top-full -left-[100vw] h-screen w-[200vw]" />
        <div onClick={onDismiss} className="pointer-events-auto absolute inset-y-0 right-full w-screen" />
        <div onClick={onDismiss} className="pointer-events-auto absolute inset-y-0 left-full w-screen" />
      </div>
      <aside
        aria-labelledby={description + '-title'}
        className="pointer-events-auto absolute w-[min(21rem,calc(100vw-24px))] rounded-panel border border-border bg-popover text-popover-foreground shadow-floating"
      >
        <span
          aria-hidden="true"
          data-guide-arrow
          className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border-border bg-popover data-[side=bottom]:border-l data-[side=bottom]:border-t data-[side=top]:border-r data-[side=top]:border-b data-[side=left]:border-t data-[side=left]:border-r data-[side=right]:border-b data-[side=right]:border-l"
        />
        <div className="max-h-[inherit] overflow-auto overscroll-contain rounded-[inherit]">
          <div
            ref={content}
            className="grid min-w-0 gap-control p-panel text-body leading-relaxed [overflow-wrap:anywhere]"
          >
            <div className="flex items-center justify-between gap-control">
              <h3 id={description + '-title'} className="font-semibold">
                {title}
              </h3>
              <IconTooltipButton
                type="button"
                size="icon-compact"
                variant="ghost"
                onClick={onDismiss}
                tooltip={t(($) => $['core-guide-close'])}
                ariaLabel={t(($) => $['core-guide-close'])}
              >
                <X aria-hidden="true" />
              </IconTooltipButton>
            </div>
            <div id={description} role="status" className="grid min-w-0 gap-field text-muted-foreground">
              {children}
            </div>
          </div>
        </div>
      </aside>
    </div>,
    anchor.closest('[role=dialog]') ?? document.body,
  );
}
