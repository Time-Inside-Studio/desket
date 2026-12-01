import {
  Activity,
  Archive,
  ArrowUpRight,
  BrainCircuit,
  Hand,
  House,
  Info,
  MessageCircle,
  ScrollText,
  Settings,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCompanionText } from '../../../shared/companion-text';
import { Button } from '../../../shared/ui/button';

type Props = {
  platformManaged?: boolean;
  hasArchive: boolean;
  name: string;
  latinName?: string;
  avatar?: string;
};

export function PanelNavigation({ platformManaged, hasArchive, name, latinName, avatar }: Props) {
  const { t } = useTranslation();
  const text = useCompanionText();
  const items = [
    { tab: 'companion', icon: House, label: t(($) => $['core-panel-overview']) },
    { tab: 'interaction', icon: Activity, label: text(($) => $['companion-solo-scene-interaction']) },
    { tab: 'library', icon: Hand, label: text(($) => $['companion-touch-and-edge-dialogue']) },
    { tab: 'chat', icon: MessageCircle, label: text(($) => $['companion-chat-history']) },
    { tab: 'memory', icon: BrainCircuit, label: text(($) => $['companion-memory-summary']), id: 'memory-nav' },
    { tab: 'logs', icon: ScrollText, label: text(($) => $['companion-model-log']) },
    { tab: 'about', icon: Info, label: text(($) => $['companion-about']), hidden: platformManaged },
  ];

  return (
    <aside id="current-role-sidebar">
      <div className="brand">
        <div className="brand-character">
          <span className="brand-avatar">
            <img
              src={avatar}
              alt={name ? t(($) => $['core-panel-identity-avatar'], { name }) : ''}
              width={612}
              height={377}
              draggable={false}
            />
          </span>
          <span className="brand-name">
            <b>{name || text(($) => $['companion-character'])}</b>
            {latinName && <small>{latinName}</small>}
          </span>
        </div>
      </div>
      <div className="panel-nav-shell">
        <Button
          variant="ghost"
          id="panel-nav-prev"
          className="panel-nav-arrow"
          type="button"
          aria-label={text(($) => $['companion-scroll-main-navigation-left'])}
          hidden
        >
          ‹
        </Button>
        <nav id="panel-nav" aria-label={text(($) => $['companion-main-navigation'])}>
          {items.map(({ tab, icon: Icon, label, id, hidden }) => (
            <Button
              key={tab}
              variant="ghost"
              className={tab === 'companion' ? 'nav-item active' : 'nav-item'}
              id={id}
              data-tab={tab}
              aria-current={tab === 'companion' ? 'page' : undefined}
              aria-controls={tab === 'about' ? 'app-about' : undefined}
              hidden={hidden}
            >
              <Icon aria-hidden="true" />
              {label}
            </Button>
          ))}
          <div className="panel-management-links">
            <Button variant="ghost" className="nav-item" data-tab="settings">
              <Settings aria-hidden="true" />
              {platformManaged ? t(($) => $['core-nav-role']) : text(($) => $['companion-preferences'])}
              {platformManaged && <ArrowUpRight className="panel-external-icon" aria-hidden="true" />}
            </Button>
            <Button variant="ghost" className="nav-item" data-tab="bunji" hidden={!hasArchive}>
              <Archive aria-hidden="true" />
              {text(($) => $['companion-character-archive'])}
              {platformManaged && <ArrowUpRight className="panel-external-icon" aria-hidden="true" />}
            </Button>
          </div>
        </nav>
        <Button
          variant="ghost"
          id="panel-nav-next"
          className="panel-nav-arrow"
          type="button"
          aria-label={text(($) => $['companion-scroll-main-navigation-right'])}
          hidden
        >
          ›
        </Button>
      </div>
    </aside>
  );
}
