import { useTranslation } from 'react-i18next';
import { ArrowDown, Users, X } from 'lucide-react';
import type { ComponentProps } from 'react';
import { Button } from '../shared/ui/button';
import { IconTooltipButton } from '../shared/ui/tooltip';
import { Notice } from '../shared/ui/page-layout';
import { cn } from '../shared/ui/utils';

export function ChatAvatar({
  name,
  avatar,
  online,
  size = 'md',
}: {
  name: string;
  avatar?: string;
  online?: boolean;
  size?: 'sm' | 'md';
}) {
  const { t } = useTranslation();
  return (
    <span className={cn('relative flex shrink-0 items-center justify-center', size === 'sm' ? 'size-8' : 'size-10')}>
      <span className="flex size-full items-center justify-center overflow-hidden rounded-full border border-border/60 bg-secondary text-body font-semibold text-primary">
        {avatar ? (
          <img src={avatar} alt="" className="size-full object-cover object-top" />
        ) : (
          Array.from(name)[0] || '?'
        )}
      </span>
      {online && (
        <span
          title={t(($) => $['core-chat-online'])}
          className={cn(
            'absolute right-0 bottom-0 rounded-full bg-success ring-2 ring-card',
            size === 'sm' ? 'size-2' : 'size-2.5',
          )}
        />
      )}
    </span>
  );
}

export function GroupAvatar({
  members,
  size = 'md',
}: {
  members: Array<{ name: string; avatar?: string }>;
  size?: 'sm' | 'md';
}) {
  const tiles = members.slice(0, 4);
  const dim = size === 'sm' ? 'size-7 rounded-panel' : 'size-10 rounded-surface';
  if (!tiles.length) {
    return (
      <span
        className={cn(
          'relative flex shrink-0 items-center justify-center overflow-hidden bg-secondary text-primary',
          dim,
        )}
      >
        <Users className={size === 'sm' ? 'size-3.5' : 'size-4.5'} />
      </span>
    );
  }
  const gridClass = tiles.length <= 2 ? 'grid-cols-2 grid-rows-1' : 'grid-cols-2 grid-rows-2';
  return (
    <span
      className={cn(
        'relative grid shrink-0 gap-px overflow-hidden border border-border/70 bg-border/60',
        dim,
        gridClass,
      )}
    >
      {tiles.map((member, index) => (
        <span
          key={`${member.name}:${index}`}
          className="flex size-full items-center justify-center overflow-hidden bg-secondary text-detail font-semibold text-primary"
        >
          {member.avatar ? (
            <img src={member.avatar} alt="" className="size-full object-cover object-top" />
          ) : (
            Array.from(member.name)[0] || '?'
          )}
        </span>
      ))}
    </span>
  );
}

export function ChatAlert({
  message,
  onDismiss,
  floating = false,
}: {
  message: string;
  onDismiss: () => void;
  floating?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Notice
      tone="error"
      className={cn(
        'flex shrink-0 items-center gap-control py-control text-caption',
        floating
          ? 'absolute inset-x-wide bottom-section z-40 rounded-surface shadow-floating'
          : 'rounded-none border-0 border-t',
      )}
    >
      <span className="min-w-0 flex-1 break-words">{message}</span>
      <IconTooltipButton
        type="button"
        size="icon-xs"
        variant="ghost"
        data-slot={floating ? 'inbox-action' : 'group-action'}
        onClick={onDismiss}
        tooltip={t(($) => $['core-common-close-notification'])}
        ariaLabel={t(($) => $['core-common-close-notification'])}
        className="text-inherit"
      >
        <X className="size-3.5" />
      </IconTooltipButton>
    </Notice>
  );
}

export function LatestMessagesButton({ className, ...props }: ComponentProps<'button'>) {
  const { t } = useTranslation();
  return (
    <Button
      type="button"
      variant="outline"
      size="compact"
      className={cn('rounded-full bg-card/95 px-field shadow-floating backdrop-blur-md', className)}
      {...props}
    >
      <ArrowDown className="size-3.5" />
      <span>{t(($) => $['core-chat-new-messages'])}</span>
    </Button>
  );
}
