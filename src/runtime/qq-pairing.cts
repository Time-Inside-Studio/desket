import type { startQrConnect } from '@tencent-connect/qqbot-connector';
const { randomUUID } = require('node:crypto');
// Local retention limit for an unfinished authorization or an unsaved credential.
const SESSION_MS = 5 * 60_000;
// Bound the wait for READY and leave a short handoff window for mobile QQ after saving.
const READY_TIMEOUT_MS = 20_000;
const HANDOFF_MS = 60_000;
const { QQOfficialAdapter } = require('./qq-official-adapter.cjs');
type Probe = { appId: string; adapter: InstanceType<typeof QQOfficialAdapter>; timer?: ReturnType<typeof setTimeout> };
type Scan = {
  id: string;
  expires: number;
  timer?: ReturnType<typeof setTimeout>;
  stop?: () => void;
  url?: string;
  credentials?: { appId: string; appSecret: string };
  userOpenid?: string;
  gateway?: 'connecting' | 'ready' | 'failed' | 'occupied';
  failure?: 'connector' | 'authorization';
};
class QQPairing {
  private scan?: Scan;
  private probe?: Probe;
  constructor(
    private connect: typeof startQrConnect = require('@tencent-connect/qqbot-connector').startQrConnect,
    private occupied = (_appId: string) => false,
  ) {}
  releaseGateway(appId?: string) {
    const probe = this.probe;
    if (!probe || (appId && appId !== probe.appId)) return;
    this.probe = undefined;
    clearTimeout(probe.timer);
    if (this.scan?.credentials?.appId === probe.appId && this.scan.gateway === 'connecting')
      this.scan.gateway = 'occupied';
    void probe.adapter.stop().catch(() => {});
  }
  private verify(scan: Scan, credentials: NonNullable<Scan['credentials']>) {
    const { appId, appSecret } = credentials;
    if (this.occupied(appId)) {
      scan.gateway = 'occupied';
      return;
    }
    const probe: Probe = { appId, adapter: new QQOfficialAdapter() };
    this.probe = probe;
    scan.gateway = 'connecting';
    const fail = () => {
      if (this.probe !== probe) return;
      scan.gateway = 'failed';
      this.releaseGateway(appId);
    };
    probe.timer = setTimeout(fail, READY_TIMEOUT_MS);
    probe.timer.unref?.();
    // No target, message handler or outbound queue before explicit role binding.
    void probe.adapter
      .start(
        { appId, targetKind: 'private', targetId: '' },
        { get: () => appSecret },
        {
          onConnection: (ready: boolean) => {
            if (!ready || this.probe !== probe || scan.gateway === 'ready') return;
            clearTimeout(probe.timer);
            scan.gateway = 'ready';
            probe.timer = setTimeout(() => {
              if (this.probe === probe) this.releaseGateway(appId);
            }, HANDOFF_MS);
            probe.timer.unref?.();
          },
          onError: fail,
        },
      )
      .catch(fail);
  }
  start() {
    this.cancel();
    const scan: Scan = { id: randomUUID(), expires: Date.now() + SESSION_MS };
    this.scan = scan;
    scan.timer = setTimeout(() => this.cancel(scan.id), SESSION_MS);
    scan.timer.unref?.();
    const active = () => this.scan === scan && !scan.failure && !scan.credentials && Date.now() < scan.expires;
    const fail = (reason: Scan['failure']) => {
      if (!active()) return;
      scan.failure = reason;
      scan.url = undefined;
      scan.stop?.();
    };
    try {
      scan.stop = this.connect(
        {
          onQrDisplayed: (url) => {
            if (active()) scan.url = url;
          },
          onQrExpired: () => {
            if (active()) scan.url = undefined;
          },
          onFailure: () => {
            fail('authorization');
          },
          onSuccess: (rows) => {
            if (!active()) return;
            const row = rows?.[0];
            if (
              rows?.length !== 1 ||
              !/^\d{1,32}$/.test(row?.appId) ||
              typeof row.appSecret !== 'string' ||
              !row.appSecret ||
              row.appSecret.length > 4000 ||
              /[\r\n]/.test(row.appSecret)
            )
              return fail('authorization');
            scan.credentials = { appId: String(row.appId), appSecret: row.appSecret };
            scan.url = undefined;
            if (typeof row.userOpenid === 'string' && /^[\w-]{1,256}$/.test(row.userOpenid))
              scan.userOpenid = row.userOpenid;
            this.verify(scan, scan.credentials);
          },
        },
        { displayQrCodeToConsole: false },
      );
    } catch {
      fail('connector');
    }
    return this.view(scan.id);
  }
  view(id: string) {
    const scan = this.scan;
    if (!scan || scan.id !== id || Date.now() >= scan.expires) return { expired: true };
    if (scan.failure) return { id, failure: scan.failure };
    return { id, url: scan.url, appId: scan.credentials?.appId, gateway: scan.gateway };
  }
  save(settings, input) {
    const c = input.connection;
    const scan = this.scan;
    if (
      c.type !== 'qq' ||
      !scan ||
      !c.scanId ||
      c.adapter !== 'qq-official' ||
      scan.id !== c.scanId ||
      !scan.credentials ||
      Date.now() >= scan.expires ||
      scan.credentials.appId !== c.appId ||
      c.key ||
      c.clearKey
    )
      throw Error('扫码授权已失效，请重新扫码');
    const result = settings.saveConnection({ ...c, key: scan.credentials.appSecret }, input.revision, scan.userOpenid);
    this.clearScan(scan);
    return result;
  }
  cancel(id?: string) {
    const scan = this.scan;
    if (id !== undefined && scan?.id !== id) return;
    this.releaseGateway();
    if (scan) this.clearScan(scan);
  }
  private clearScan(scan: Scan) {
    this.scan = undefined;
    scan.userOpenid = undefined;
    clearTimeout(scan.timer);
    scan.credentials = undefined;
    scan.url = undefined;
    scan.stop?.();
  }
}
module.exports = { QQPairing };
