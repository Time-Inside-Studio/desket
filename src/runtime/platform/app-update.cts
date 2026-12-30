const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { compareVersions } = require('../character-library.cjs');
const { createGithubGateway } = require('./github-request.cjs');
const { createAnnouncements } = require('./announcements.cjs');

const REPOSITORY = 'Time-Inside-Studio/desket';
const DAY_MS = 86_400_000;
const VERSION = /^\d+\.\d+\.\d+(?:-(?:dev|alpha|beta|rc)(?:\.\d+)?)?$/;
type Asset = { name: string; state: string; digest?: string; size: number };
type Release = { tag_name: string; prerelease: boolean; draft: boolean; body?: string; assets: Asset[] };
type Candidate = { version: string; notes: string; asset: Asset; hash: string };

function selectRelease(releases: Release[], installed: string, suffix: string) {
  const current = installed.replace(/-dev-[a-f0-9]{7}$/, '-dev');
  if (!VERSION.test(current) || !Array.isArray(releases)) throw Error('update-version');
  let best: Candidate | undefined;
  for (const release of releases) {
    if (release.draft || !release.tag_name?.startsWith('v')) continue;
    const version = release.tag_name.slice(1);
    if (!VERSION.test(version) || (!current.includes('-') && (release.prerelease || version.includes('-')))) continue;
    if (compareVersions(version, best?.version ?? current) <= 0) continue;
    const asset = release.assets?.find(item => item.name === 'Desket-' + version + '-' + suffix && item.state === 'uploaded');
    if (!asset || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > 2 ** 31) continue;
    if (!asset.digest || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) continue;
    best = { version, notes: release.body?.slice(0, 4096) ?? '', asset, hash: asset.digest.slice(7) };
  }
  return best;
}

type Options = {
  current: string;
  suffix: string;
  root: string;
  downloads: string;
  packaged: boolean;
  reveal: (file: string) => void;
  request?: typeof fetch;
  notify: () => void;
  githubRoot?: string;
};

function createAppUpdates({ current, suffix, root, downloads, packaged, reveal, notify, request = fetch, githubRoot = root }: Options) {
  const preferences = path.join(root, 'app-update.json');
  let automatic = packaged;
  let checked = 0;
  let phase = 'idle';
  let progress = 0;
  let candidate: Candidate | undefined;
  let completed: string | undefined;
  let controller: AbortController | undefined;
  let closed = false;
  const github = createGithubGateway(githubRoot, request);
  const announcements = createAnnouncements({ root: githubRoot, platform: process.platform === 'darwin' ? 'apple' : 'desktop', version: current, github });
  let announcementState: unknown[] = announcements.pending('zh-CN');
  try {
    const saved = JSON.parse(fs.readFileSync(preferences, 'utf8'));
    if (typeof saved.automatic === 'boolean') automatic = saved.automatic;
    if (saved.current === current && saved.checked <= Date.now()) checked = Number(saved.checked) || 0;
  } catch { /* First run uses the distribution defaults. */ }

  function save() {
    const temp = preferences + '.tmp';
    fs.writeFileSync(temp, JSON.stringify({ current, automatic, checked }), 'utf8');
    fs.renameSync(temp, preferences);
  }

  async function check(signal: AbortSignal) {
    const response = await github.request('https://api.github.com/repos/' + REPOSITORY + '/releases?per_page=100', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Desket' },
    });
    if (!response.ok) throw Error('update-check');
    const releases = await response.json();
    signal.throwIfAborted();
    candidate = selectRelease(releases, current, suffix);
    phase = candidate ? 'available' : 'current';
    checked = candidate ? 0 : Date.now();
    save();
  }
  async function refreshAnnouncements() {
    await announcements.refresh();
    announcementState = announcements.pending('zh-CN');
    notify();
  }

  async function download(update: Candidate, signal: AbortSignal) {
    const { asset, version, hash } = update;
    const url = 'https://github.com/' + REPOSITORY + '/releases/download/v' + version + '/' + asset.name;
    const response = await github.stream(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(30 * 60_000)]) });
    if (!response.ok || !response.body) throw Error('update-download');
    await fs.promises.mkdir(downloads, { recursive: true });
    const temp = path.join(downloads, '.' + randomUUID() + '.part');
    const digest = createHash('sha256');
    let bytes = 0;
    const file = await fs.promises.open(temp, 'wx', 0o600);
    try {
      try {
        for await (const chunk of response.body) {
          signal.throwIfAborted();
          bytes += chunk.byteLength;
          if (bytes > asset.size) throw Error('update-size');
          digest.update(chunk);
          await file.writeFile(chunk);
          const next = Math.min(99, Math.floor(bytes * 100 / asset.size));
          if (progress !== next && !closed) {
            progress = next;
            notify();
          }
        }
      } finally {
        await file.close();
      }
      signal.throwIfAborted();
      if (bytes !== asset.size || digest.digest('hex') !== hash) throw Error('update-digest');
      let target = path.join(downloads, asset.name);
      try {
        await fs.promises.link(temp, target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        target = path.join(downloads, randomUUID() + '-' + asset.name);
        await fs.promises.link(temp, target);
      }
      completed = target;
      phase = 'ready';
      progress = 100;
    } finally {
      await fs.promises.rm(temp, { force: true });
    }
  }

  function start(update?: Candidate) {
    if (closed || controller) return;
    controller = new AbortController();
    phase = update ? 'downloading' : 'checking';
    progress = 0;
    if (!update) candidate = undefined;
    const task = update ? download(update, controller.signal) : check(controller.signal);
    notify();
    void task.catch(() => { phase = 'failed'; }).finally(() => {
      controller = undefined;
      if (!closed) notify();
    });
  }

  function daily() {
    if (automatic && !closed && !candidate && Date.now() - checked >= DAY_MS) start();
  }
  const firstCheck = setTimeout(daily, 30_000);
  const timer = setInterval(daily, DAY_MS);
  return {
    command(action: string, enabled?: boolean, proxies?: unknown) {
      if (!closed && !controller) {
        if (action === 'check') start();
        if (action === 'download' && candidate && phase !== 'ready') start(candidate);
        if (action === 'reveal' && completed && phase === 'ready') reveal(completed);
      }
      if (!closed && action === 'auto' && typeof enabled === 'boolean') {
        automatic = enabled;
        save();
        notify();
      }
      if (!closed && action === 'github-config') return github.configure(inputMode(enabled), proxies);
      if (!closed && action === 'github-status') return github.status();
      if (!closed && action === 'announcements') return typeof proxies === 'string' ? announcements.pending(proxies) : announcementState;
      if (!closed && action === 'announcement-refresh' && !controller) {
        controller = new AbortController();
        void refreshAnnouncements().catch(() => {}).finally(() => { controller = undefined; });
      }
      if (!closed && action === 'announcement-ack' && typeof proxies === 'object' && proxies && 'id' in proxies && 'revision' in proxies) {
        announcements.acknowledge(String(proxies.id), Number(proxies.revision));
        announcementState = announcements.pending('zh-CN');
        notify();
      }
      return { phase, automatic, progress, version: candidate?.version, notes: candidate?.notes };
    },
    close() {
      closed = true;
      clearTimeout(firstCheck);
      clearInterval(timer);
      controller?.abort();
    },
  };
}

function inputMode(value: unknown) {
  if (value === 'auto' || value === 'official' || value === 'proxy') return value;
  throw Error('github-settings-invalid');
}

module.exports = { createAppUpdates, selectRelease };
