import type { PageLocation } from '../breadcrumbs';
import type { ShortcutBindings, ShortcutStatuses } from '../../../../shared/contracts/desktop-shortcuts';
import type { Instance, RosterView } from '../roster';
import type { LibraryView, LaunchHistory } from './library-model';
import type { WorldInteractionsProps } from './world-interactions';

export type WorkspaceTarget = PageLocation['target'] & { traceId?: string; incidentId?: string };
export type RoleTarget = Pick<Instance, 'characterId' | 'version'>;
export type BotSummary = {
  id: string;
  name: string;
  missingKey: boolean;
  roles: (RoleTarget & {
    state: 'identifying' | 'disabled' | 'unbound' | 'error' | 'paused' | 'online' | 'connecting';
  })[];
};
export type PocketSyncPeerSummary = {
  id: string;
  label: string;
  platform: string;
  connected: boolean;
  realtime: boolean;
  syncing: boolean;
  pending: boolean;
  lastSyncAt?: number;
};

export type PocketSyncSummary = {
  configured: boolean;
  running: boolean;
  automatic?: boolean;
  paused?: boolean;
  onlineCount: number;
  totalCount: number;
  realtime: boolean;
  syncing: boolean;
  needsReview: boolean;
  hasPending: boolean;
  peers?: PocketSyncPeerSummary[];
};

export type WorkspaceView = LibraryView &
  Omit<RosterView, 'items'> &
  Pick<WorldInteractionsProps['view'], 'world' | 'multiChat' | 'pluginInteractions'> & {
    activeId?: string;
    platform?: string;
    shortcutBindings?: ShortcutBindings;
    shortcutStatus?: ShortcutStatuses;
    guidesPaused?: boolean;
    bots?: BotSummary[];
    pocketSync?: PocketSyncSummary;
    version: string;
    buildId?: string;
    bunVersion?: string;
    extensions: { packageId: string; current: boolean; enabled: boolean }[];
    runtime: Partial<Instance> & { phase: string };
    canStart: boolean;
    hasPackageOpens?: boolean;
    canLaunch?: boolean;
    launchHistory: LaunchHistory[];
    historyError?: string;
    error?: string;
    errors?: { error: string }[];
    shutdown?: { phase: string; error?: string };
    ui: { items: { id?: string; kind: string; page?: string; label?: string }[] };
    vibrancySupported?: boolean;
    general?: {
      windowBackdrop?: 'off' | 'frosted' | 'mica';
      backgroundMode?: string;
      backgroundScope?: string;
      imageId?: string;
      collectionId?: string;
    };
  };
