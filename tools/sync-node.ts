import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { version } from '../package.json';

const runtime = createRequire(new URL('../dist/runtime/platform/pocket-sync.cjs', import.meta.url));
const { createApplicationData, createServiceDisposer } = runtime('./application-data.cjs');
const { SettingsRepository } = runtime('./settings-repository.cjs');
const { createPocketSync } = runtime('./pocket-sync.cjs');
const { createPocketResources } = runtime('./pocket-resources.cjs');
const { exchangeGroups } = runtime('./pocket-groups.cjs');
const { Store } = runtime('../shared-chat/store.cjs');
const { addresses, local } = runtime('./pocket-discovery.cjs');

function credentialStore(file: string) {
  const key = readFileSync(file);
  if (key.length !== 32) throw Error('Expected a 32-byte node secret');
  return {
    isEncryptionAvailable: () => true,
    encryptString(value: string) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      const sealed = Buffer.concat([cipher.update(value), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), sealed]);
    },
    decryptString(value: Buffer) {
      const decipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12));
      decipher.setAuthTag(value.subarray(12, 28));
      return Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}

export async function startNode(options: {
  root: string;
  secret: string;
  nat?: boolean;
  relay?: string;
  publicAddress?: string;
  localOnly?: boolean;
  scopes?: string[];
}) {
  const root = resolve(options.root);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const settings = new SettingsRepository(root, { safeStorage: credentialStore(options.secret) });
  const applicationData = createApplicationData({
    root,
    settings,
    hostVersion: version,
    empty: true,
    publisherSource: runtime('./trust-authority.cjs'),
  });
  const { packageService } = applicationData;
  const dispose = createServiceDisposer({ packageService, settings, applicationData });
  const transfers = new Map<string, ReturnType<typeof createPocketResources>>();
  const transfer = (peer: string) => {
    if (!transfers.has(peer)) transfers.set(peer, createPocketResources({ packageService }));
    return transfers.get(peer);
  };
  const invitationFile = join(root, 'invitation.txt');
  let timer: ReturnType<typeof setInterval>;
  let sync;
  let closing: Promise<void> | undefined;
  function close() {
    return (closing ??= (async () => {
      clearInterval(timer);
      sync?.stop();
      rmSync(invitationFile, { force: true });
      await dispose();
    })());
  }
  try {
    settings.library = packageService.library;
    settings.content = packageService.content;
    await packageService.restore();
    const chat = { store: new Store(root) };
    const network = options.localOnly
      ? { addresses: () => ['127.0.0.1'], local: (ip: string) => ip === '127.0.0.1', port: 0 }
      : { addresses, local, port: 39761 };
    sync = createPocketSync(settings, () => {}, network, {
      groups: (input) => exchangeGroups(settings, chat, input),
      resources: {
        handle: (route, input, scopes, peer) => transfer(peer).handle(route, input, scopes),
        handleFile: (request, scopes, peer) => transfer(peer).handleFile(request, scopes),
        handleObject: (request, scopes, peer) => transfer(peer).handleObject(request, scopes),
        stop(peer?: string) {
          for (const [id, service] of transfers) {
            if (peer && id !== peer) continue;
            service.stop();
            transfers.delete(id);
          }
        },
      },
    });
    const scopes = options.scopes ?? [
      'characters',
      'collections',
      'preferences',
      'wardrobe',
      'care',
      'events',
      'messages',
      'groups',
      'summaries',
      'memories',
      'worldbook',
    ];
    const access = await sync.command('pocket-options', { scopes, automatic: true });
    if (access.scopes.length !== scopes.length) throw Error('Invalid node scope');
    await sync.command('pocket-relay', {
      address: options.relay ?? '',
      endpoint: options.publicAddress,
      nat: options.nat,
    });
    await sync.resume();
    rmSync(invitationFile, { force: true });
    async function invite() {
      const state = await sync.command('pocket-invite', {});
      const value = state.invite;
      rmSync(invitationFile, { force: true });
      writeFileSync(invitationFile, value, { mode: 0o600, flag: 'wx' });
    }
    let refreshing = false;
    timer = setInterval(async () => {
      if (closing || refreshing) return;
      refreshing = true;
      try {
        await sync.resume();
        const status = await sync.command('pocket-status', {});
        if (!status.invite) rmSync(invitationFile, { force: true });
      } catch {
        console.error('sync.node.refresh_failed');
      } finally {
        refreshing = false;
      }
    }, 5000);
    return { close, invite };
  } catch (error) {
    await close();
    throw error;
  }
}

if (import.meta.main) {
  const {
    DESKET_NODE_ROOT: root,
    DESKET_NODE_SECRET: secret,
    DESKET_RELAY_HOST: relay,
    DESKET_PUBLIC_ENDPOINT: publicAddress,
    DESKET_NODE_SCOPES: scopes,
  } = process.env;
  if (!root || !secret) throw Error('Set DESKET_NODE_ROOT and DESKET_NODE_SECRET');
  const node = await startNode({
    root,
    secret,
    relay,
    publicAddress,
    nat: process.env.DESKET_NAT_PMP === '1',
    scopes: scopes?.split(','),
  });
  const invite = () => node.invite().catch(() => console.error('sync.node.invite_failed'));
  if (process.argv.includes('--invite')) await invite();
  if (process.platform !== 'win32') process.on('SIGUSR1', invite);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void node.close());
}
