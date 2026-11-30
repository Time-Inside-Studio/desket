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
      setAppearance(appearance: 'light' | 'dark'): Promise<void>;
      droppedPath(file: File): string;
      onChange(callback: () => void): () => void;
      onChatChange(callback: () => void): () => void;
      onNavigate(callback: (target: any) => void): () => void;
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
    __creativeReady?: boolean;
    __creativeView?: unknown;
    __creativeArtView?: unknown;
  }
}
