export type MemorySnapshot = {
  sampledAt: number;
  elapsedMs: number;
  processInfo: boolean;
  processes: {
    pid: number;
    name: string;
    kind: string;
    workingBytes: number | null;
    privateBytes?: number;
  }[];
  windows: {
    id: number;
    kind: string;
    visible: boolean;
    browserPid?: number;
    pet?: { cacheBytes: number; cacheLimit: number; cacheImages: number; frameBytes: number };
    wardrobe?: { thumbnailBytes: number; thumbnailLimit: number; compositeBytes: number; compositeLimit: number };
    renderer: {
      heapBytes: number | null;
      domNodes: number;
      images: number;
      imageBytes: number;
      canvases: number;
      canvasBytes: number;
    } | null;
  }[];
  runtime: {
    name: string;
    pid: number;
    rss: number;
    heapUsed: number;
    heapTotal: number;
    external: number;
    arrayBuffers: number;
    roles: number;
    plugins: number;
    cachedPacks: number;
    cachedPackEntries: number;
  };
  go?: {
    pid: number;
    heapBytes: number;
    heapReservedBytes: number;
    heapReleasedBytes: number;
    runtimeBytes: number;
    goroutines: number;
  };
  devAssets?: { bytes: number; files: number; largest: { name: string; bytes: number }[] };
  allocations?: { bytes: number; stack: string[] }[];
  heap?: {
    bytes: number;
    capacityBytes: number;
    extraBytes: number;
    objectCount: number;
    types: { name: string; count: number; bytes?: number }[];
  };
};
