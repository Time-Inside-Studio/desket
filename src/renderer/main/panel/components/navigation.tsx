import { useLayoutEffect, useRef } from 'react';
import {
  Activity,
  Archive,
  ArrowUpRight,
  BrainCircuit,
  Hand,
  House,
  MessageCircle,
  ScrollText,
  Settings,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePanelText } from '../../../shared/panel-text';
import { useCompanionText } from '../../../shared/companion-text';
import { Button } from '../../../shared/ui/button';
import { IconTooltipButton } from '../../../shared/ui/tooltip';
import { ScrollArea } from '../../../shared/ui/scroll-area';

type Props = {
  platformManaged?: boolean;
  hasArchive: boolean;
  name: string;
  latinName?: string;
  avatar?: string;
};

export function PanelNavigation({ platformManaged, hasArchive, name, latinName, avatar }: Props) {
  const { t, i18n } = useTranslation();
  const text = useCompanionText();
  const panel = usePanelText();
  const destination = (target: string) =>
    platformManaged ? panel(($) => $['panel-open-in-main'], { target }) : undefined;
  const navRef = useRef<HTMLElement>(null);
  const highlightRef = useRef<HTMLSpanElement>(null);

  const items = [
    { tab: 'companion', icon: House, label: t(($) => $['core-panel-overview']) },
    { tab: 'interaction', icon: Activity, label: text(($) => $['companion-solo-scene-interaction']) },
    { tab: 'chat', icon: MessageCircle, label: text(($) => $['companion-chat-history']) },
    { tab: 'memory', icon: BrainCircuit, label: text(($) => $['companion-memory-summary']), id: 'memory-nav' },
    { tab: 'library', icon: Hand, label: text(($) => $['companion-touch-and-edge-dialogue']) },
  ];

  useLayoutEffect(() => {
    const list = navRef.current;
    const indicator = highlightRef.current;
    if (!list || !indicator) return;

    const update = (animate: boolean) => {
      const active = list.querySelector<HTMLButtonElement>('[aria-current="page"]');
      if (!active || !active.offsetWidth) {
        indicator.hidden = true;
        return;
      }
      const rowRect = active.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();
      const offset = `translate(${rowRect.left - listRect.left + list.scrollLeft}px, ${rowRect.top - listRect.top + list.scrollTop}px)`;
      const width = rowRect.width + 'px';
      const height = rowRect.height + 'px';
      if (
        !indicator.hidden &&
        indicator.style.transform === offset &&
        indicator.style.width === width &&
        indicator.style.height === height
      )
        return;
      indicator.style.transition = animate && !indicator.hidden ? '' : 'none';
      indicator.style.transform = offset;
      indicator.style.width = width;
      indicator.style.height = height;
      indicator.hidden = false;
    };

    update(false);
    const mutationObserver = new MutationObserver(() => update(true));
    mutationObserver.observe(list, { subtree: true, attributes: true, attributeFilter: ['aria-current', 'class'] });
    const resizeObserver = new ResizeObserver(() => update(false));
    resizeObserver.observe(list);
    for (const button of list.querySelectorAll('button')) resizeObserver.observe(button);
    return () => {
      mutationObserver.disconnect();
      resizeObserver.disconnect();
    };
  }, [i18n.language]);

  return (
    <aside id="current-role-sidebar">
      <div className="brand">
        <div className="brand-character">
          <span className="brand-avatar">
            {avatar ? (
              <img
                src={avatar}
                alt={name ? t(($) => $['core-panel-identity-avatar'], { name }) : ''}
                className="size-full object-cover object-top"
                draggable={false}
              />
            ) : (
              <span aria-hidden="true">{Array.from(name)[0] || '?'}</span>
            )}
          </span>
          <span className="brand-name">
            <b>{name || text(($) => $['companion-character'])}</b>
            {latinName && <small>{latinName}</small>}
          </span>
        </div>
      </div>
      <div className="panel-nav-shell">
        <IconTooltipButton
          variant="ghost"
          size="icon-compact"
          id="panel-nav-prev"
          className="panel-nav-arrow"
          type="button"
          tooltip={text(($) => $['companion-scroll-main-navigation-left'])}
          ariaLabel={text(($) => $['companion-scroll-main-navigation-left'])}
          hidden
        >
          ‹
        </IconTooltipButton>
        <ScrollArea className="panel-nav-scroll min-h-0 flex-1" viewport={{ tabIndex: undefined }}>
          <nav
            ref={navRef}
            id="panel-nav"
            className="platform-navigation-list relative"
            aria-label={text(($) => $['companion-main-navigation'])}
          >
            <span
              ref={highlightRef}
              className="nav-highlight pointer-events-none absolute [inset:0_auto_auto_0] rounded-control bg-card"
              aria-hidden="true"
              hidden
            />
            {items.map(({ tab, icon: Icon, label, id }) => (
              <Button
                key={tab}
                variant="ghost"
                className={tab === 'companion' ? 'nav-item active relative' : 'nav-item relative'}
                id={id}
                data-tab={tab}
                aria-current={tab === 'companion' ? 'page' : undefined}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </Button>
            ))}
          </nav>
        </ScrollArea>
        <IconTooltipButton
          variant="ghost"
          size="icon-compact"
          id="panel-nav-next"
          className="panel-nav-arrow"
          type="button"
          tooltip={text(($) => $['companion-scroll-main-navigation-right'])}
          ariaLabel={text(($) => $['companion-scroll-main-navigation-right'])}
          hidden
        >
          ›
        </IconTooltipButton>
      </div>
      <div className="panel-management-links">
        <Button variant="ghost" className="nav-item" data-tab="logs">
          <ScrollText aria-hidden="true" />
          <span>{text(($) => $['companion-model-log'])}</span>
        </Button>
        <Button
          variant="ghost"
          className="nav-item"
          data-tab="archive"
          hidden={!hasArchive}
          aria-label={destination(text(($) => $['companion-character-archive']))}
          title={destination(text(($) => $['companion-character-archive']))}
        >
          <Archive aria-hidden="true" />
          <span>{text(($) => $['companion-character-archive'])}</span>
          {platformManaged && <ArrowUpRight className="panel-external-icon" aria-hidden="true" />}
        </Button>
        <Button
          variant="ghost"
          className="nav-item"
          data-tab="settings"
          aria-label={destination(t(($) => $['core-nav-role']))}
          title={destination(t(($) => $['core-nav-role']))}
        >
          <Settings aria-hidden="true" />
          <span>{platformManaged ? t(($) => $['core-nav-role']) : text(($) => $['companion-preferences'])}</span>
          {platformManaged && <ArrowUpRight className="panel-external-icon" aria-hidden="true" />}
        </Button>
      </div>
    </aside>
  );
}
