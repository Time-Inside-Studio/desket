import type { PageLocation } from '../breadcrumbs';
import type { Instance, RosterView } from '../roster';
import type { LibraryView, LaunchHistory } from './library-model';
import type { WorldInteractionsProps } from './world-interactions';

export type WorkspaceTarget = PageLocation['target'] & { traceId?: string; incidentId?: string };
export type RoleTarget = Pick<Instance, 'characterId' | 'version'>;
export type WorkspaceView = LibraryView &
  Omit<RosterView, 'items'> &
  Pick<WorldInteractionsProps['view'], 'world' | 'multiChat' | 'pluginInteractions'> & {
    activeId?: string;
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
    ui: { items: { kind: string; page?: string; label?: string }[] };
    vibrancySupported?: boolean;
    general?: {
      windowBackdrop?: 'off' | 'frosted' | 'mica';
      backgroundMode?: string;
      backgroundScope?: string;
      imageId?: string;
      collectionId?: string;
    };
  };
