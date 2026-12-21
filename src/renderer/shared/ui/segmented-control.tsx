import { useLayoutEffect, useRef, type ComponentProps } from 'react';
import { cn } from './utils';

type Props = ComponentProps<'div'> & {
  as?: 'div' | 'nav';
  value: string | undefined;
};

export function SegmentedControl({ as: Root = 'div', className, value, children, ...props }: Props) {
  const indicator = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const marker = indicator.current;
    const group = marker?.parentElement;
    if (!marker || !group) return;
    const active = group.querySelector<HTMLElement>(
      ':scope > :is([aria-current="page"], [aria-pressed="true"], [aria-selected="true"])',
    );
    if (!active) {
      marker.hidden = true;
      return;
    }

    function position(animate: boolean) {
      if (!active.offsetWidth) {
        marker.hidden = true;
        return;
      }
      const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = active;
      const transform = `translate(${offsetLeft}px, ${offsetTop}px)`;
      const width = offsetWidth + 'px';
      const height = offsetHeight + 'px';
      if (
        !marker.hidden &&
        marker.style.transform === transform &&
        marker.style.width === width &&
        marker.style.height === height
      )
        return;
      marker.style.transition = animate && !marker.hidden ? '' : 'none';
      Object.assign(marker.style, { transform, width, height });
      marker.hidden = false;
    }

    position(true);
    const observer = new ResizeObserver(() => position(false));
    observer.observe(group);
    for (const item of group.children) {
      if (item !== marker) observer.observe(item);
    }
    return () => observer.disconnect();
  }, [value, children]);

  return (
    <Root
      data-segmented-control
      className={cn(
        'relative inline-flex w-fit max-w-full flex-wrap gap-0.5 rounded-panel border border-border bg-secondary p-[3px]',
        className,
      )}
      {...props}
    >
      <span
        ref={indicator}
        data-segmented-indicator
        className="pointer-events-none absolute top-0 left-0 rounded-control border border-border bg-card shadow-(--shadow-control)"
        aria-hidden="true"
        hidden
      />
      {children}
    </Root>
  );
}
