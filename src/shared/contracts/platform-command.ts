export const PLATFORM_CHANNELS = {
  library: 'platform:library',
  packages: 'platform:packages',
  settings: 'platform:settings',
  chat: 'platform:chat',
  archive: 'platform:archive',
  graph: 'platform:graph',
  diagnostics: 'platform:diagnostics',
} as const;

export type PlatformChannel = (typeof PLATFORM_CHANNELS)[keyof typeof PLATFORM_CHANNELS];
export type PlatformCommandInput = Record<string, unknown>;

export function isPlatformCommand(command: unknown, input: unknown): input is PlatformCommandInput | undefined {
  return (
    typeof command === 'string' &&
    /^[a-z][a-z0-9:-]{0,127}$/.test(command) &&
    (input === undefined || (input !== null && typeof input === 'object' && !Array.isArray(input)))
  );
}
