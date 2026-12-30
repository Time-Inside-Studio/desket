import { execFileSync } from 'node:child_process';

const DEFAULT_TIMESTAMP_URL = 'http://timestamp.digicert.com';
const SHA1_THUMBPRINT = /^[a-f0-9]{40}$/i;

export type WindowsSignConfig =
  | {
      mode: 'pfx';
      tool: string;
      pfxPath: string;
      password?: string;
      timestampUrl: string | null;
      description?: string;
    }
  | {
      mode: 'store';
      tool: string;
      thumbprint: string;
      timestampUrl: string | null;
      description?: string;
    }
  | {
      mode: 'custom';
      tool: string;
      args: string[];
      timestampUrl: string | null;
      description?: string;
    };

function normalizeTimestampUrl(raw: string | undefined): string | null {
  if (raw === undefined) return DEFAULT_TIMESTAMP_URL;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('DESKET_WIN_SIGN_TIMESTAMP_URL must be an HTTP(S) URL or empty.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('DESKET_WIN_SIGN_TIMESTAMP_URL must use http:// or https://.');
  }
  return trimmed;
}

function parseCustomArgs(raw: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('DESKET_WIN_SIGN_ARGS must be a JSON array of strings.');
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    !parsed.every((item) => typeof item === 'string' && item.length > 0)
  ) {
    throw new Error('DESKET_WIN_SIGN_ARGS must be a non-empty JSON array of non-empty strings.');
  }
  return parsed;
}

export function resolveWindowsSignConfig(
  env: Record<string, string | undefined> = process.env,
): WindowsSignConfig | null {
  const tool = env.DESKET_WIN_SIGN_TOOL?.trim() || 'signtool';
  const pfxPath = env.DESKET_WIN_SIGN_PFX?.trim() || '';
  const password = env.DESKET_WIN_SIGN_PASSWORD;
  const rawThumbprint = env.DESKET_WIN_SIGN_SHA1?.trim() || '';
  const rawArgs = env.DESKET_WIN_SIGN_ARGS?.trim() || '';
  const description = env.DESKET_WIN_SIGN_DESCRIPTION?.trim() || undefined;

  const modes = [Boolean(pfxPath), Boolean(rawThumbprint), Boolean(rawArgs)].filter(Boolean).length;
  if (modes > 1) {
    throw new Error('Specify only one of DESKET_WIN_SIGN_PFX, DESKET_WIN_SIGN_SHA1, or DESKET_WIN_SIGN_ARGS.');
  }
  if (modes === 0) {
    if (password) {
      throw new Error('DESKET_WIN_SIGN_PASSWORD requires DESKET_WIN_SIGN_PFX.');
    }
    return null;
  }

  const timestampUrl = normalizeTimestampUrl(env.DESKET_WIN_SIGN_TIMESTAMP_URL);
  if (pfxPath) {
    return {
      mode: 'pfx',
      tool,
      pfxPath,
      ...(password ? { password } : {}),
      timestampUrl,
      ...(description ? { description } : {}),
    };
  }
  if (rawThumbprint) {
    if (password) {
      throw new Error('DESKET_WIN_SIGN_PASSWORD requires DESKET_WIN_SIGN_PFX.');
    }
    const thumbprint = rawThumbprint.replaceAll(/[\s:]/g, '');
    if (!SHA1_THUMBPRINT.test(thumbprint)) {
      throw new Error('DESKET_WIN_SIGN_SHA1 must be a 40-character hex certificate thumbprint.');
    }
    return {
      mode: 'store',
      tool,
      thumbprint,
      timestampUrl,
      ...(description ? { description } : {}),
    };
  }
  if (password) {
    throw new Error('DESKET_WIN_SIGN_PASSWORD requires DESKET_WIN_SIGN_PFX.');
  }
  return {
    mode: 'custom',
    tool,
    args: parseCustomArgs(rawArgs),
    timestampUrl,
    ...(description ? { description } : {}),
  };
}

export function buildWindowsSignArgs(config: WindowsSignConfig, files: string[]): string[] {
  if (files.length === 0) throw new Error('Provide at least one Windows binary to sign.');
  const args = ['sign', '/fd', 'SHA256'];
  if (config.mode === 'pfx') {
    args.push('/f', config.pfxPath);
    if (config.password) args.push('/p', config.password);
  } else if (config.mode === 'store') {
    args.push('/sha1', config.thumbprint);
  } else {
    args.push(...config.args);
  }
  if (config.description) args.push('/d', config.description);
  if (config.timestampUrl) args.push('/tr', config.timestampUrl, '/td', 'SHA256');
  args.push(...files);
  return args;
}

function redactSecret(message: string, secret: string | undefined): string {
  if (!secret) return message;
  return message.replaceAll(secret, '***');
}

export function signWindowsFiles(
  files: string[],
  options: {
    env?: Record<string, string | undefined>;
    run?: (tool: string, args: string[]) => void;
    warn?: (message: string) => void;
    warnIfUnsigned?: boolean;
  } = {},
): boolean {
  const config = resolveWindowsSignConfig(options.env);
  if (!config) {
    if (options.warnIfUnsigned !== false) {
      const warn = options.warn ?? console.warn;
      warn(
        '[sign] Windows Authenticode signing is not configured; binaries are unsigned and may trigger antivirus or ransomware shield false positives (set DESKET_WIN_SIGN_PFX, DESKET_WIN_SIGN_SHA1, or DESKET_WIN_SIGN_ARGS).',
      );
    }
    return false;
  }
  const args = buildWindowsSignArgs(config, files);
  const run =
    options.run ??
    ((tool: string, commandArgs: string[]) => {
      execFileSync(tool, commandArgs, { stdio: 'inherit', windowsHide: true });
    });
  try {
    run(config.tool, args);
    return true;
  } catch (error) {
    const secret = config.mode === 'pfx' ? config.password : undefined;
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Windows Authenticode signing failed: ${redactSecret(detail, secret)}`);
  }
}
