export {};

declare global {
  interface Window {
    platform: {
      command(name: string, input?: unknown): Promise<any>;
      settings(name: string, input?: unknown): Promise<any>;
      update(name: string, input?: unknown): Promise<any>;
      packages(name: string, input?: unknown): Promise<any>;
      archive(name: string, input?: unknown): Promise<any>;
      graph(name: string, input?: unknown): Promise<any>;
      chat(name: string, input?: unknown): Promise<any>;
      diagnostics(name: string, input?: unknown): Promise<any>;
      startup?(stage: 'paint' | 'data-ready' | 'interactive' | 'page-ready', durationMs: number, page?: string): void;
      devMemory?(detail?: boolean): Promise<import('../renderer/main/platform/dev-memory-types').MemorySnapshot>;
      setAppearance(
        appearance: 'light' | 'dark',
        palette: Record<string, string>,
        preference?: 'system' | 'light' | 'dark',
        accentPair?: { light: string; dark: string },
        typography?: import('../renderer/shared/typography').TypographyPreference,
      ): Promise<void>;
      listSystemFonts(): Promise<{ fonts: string[]; error?: string }>;
      droppedPath(file: File): string;
      onNativeFileDrop?(callback: (event: { paths: string[]; x: number; y: number }) => void): () => void;
      onChange(callback: () => void): () => void;
      onAppUpdate(callback: () => void): () => void;
      onChatChange(callback: () => void): () => void;
      onNavigate(callback: (target: any) => void): () => void;
    };
    windowAppearance?: {
      panelAppearance?: () => Promise<'light' | 'dark' | null>;
      onPanelAppearance?: (listener: (mode: 'light' | 'dark') => void) => () => void;
      panelAccent?: () => Promise<{ light: string; dark: string } | null>;
      onPanelAccent?: (listener: (pair: { light: string; dark: string }) => void) => () => void;
      panelTypography?: () => Promise<import('../renderer/shared/typography').TypographyPreference | null>;
      onPanelTypography?: (
        listener: (pref: import('../renderer/shared/typography').TypographyPreference) => void,
      ) => () => void;
    };
    PlatformSettings: any;
    PlatformAssets: any;
    CharacterArchivePanel: any;
    RelationshipGraphVendor: {
      Graph: typeof import('@antv/g6').Graph;
      ForceGraph3D: typeof import('3d-force-graph').default;
      THREE: typeof import('three');
    };
    __platformReady?: boolean;
    __desketCanRelease?: () => boolean;
    __creativeReady?: boolean;
    __creativeView?: unknown;
    __creativeArtView?: unknown;
  }
}
