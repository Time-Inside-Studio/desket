import { ipcRenderer } from 'desket-host';

type ResourceType = 'image' | 'script' | 'link' | 'audio' | 'video' | 'source' | 'other';
type ResourceScheme = 'character' | 'content' | 'file' | 'http' | 'https' | 'data' | 'blob' | 'other';
type ResourceDetails = { resourceType?: ResourceType; resourceScheme?: ResourceScheme; resource?: string };

function resourceDetails(target: EventTarget | null, scriptFile?: string): ResourceDetails {
  const element = target as { tagName?: unknown; src?: unknown; href?: unknown } | null;
  const tag = typeof element?.tagName === 'string' ? element.tagName.toLowerCase() : '';
  const types: Record<string, ResourceType> = {
    img: 'image',
    script: 'script',
    link: 'link',
    audio: 'audio',
    video: 'video',
    source: 'source',
  };
  const resourceType = scriptFile ? 'script' : types[tag] || 'other';
  const address =
    scriptFile ||
    (typeof element?.src === 'string' ? element.src : typeof element?.href === 'string' ? element.href : '');
  const details: ResourceDetails = { resourceType };
  if (!address || address.length > 8192) return details;
  try {
    const url = new URL(address, window.location.href);
    const scheme = url.protocol.slice(0, -1);
    details.resourceScheme =
      url.protocol === 'desket-asset:' && ['character', 'content'].includes(url.hostname)
        ? (url.hostname as ResourceScheme)
        : ['file', 'http', 'https', 'data', 'blob'].includes(scheme)
          ? (scheme as ResourceScheme)
          : 'other';
    let parts: string[] | undefined;
    if (details.resourceScheme === 'character' && !url.username && !url.password && !url.port) {
      const segments = url.pathname.split('/').slice(1).map(decodeURIComponent);
      const characterId = segments.shift();
      if (characterId && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(characterId)) parts = ['payload', ...segments];
    } else if (details.resourceScheme === 'file') {
      const page = new URL(window.location.href),
        marker = '/dist/renderer/',
        index = page.pathname.lastIndexOf(marker);
      const prefix = index >= 0 ? page.pathname.slice(0, index) + marker : '';
      if (page.protocol === 'file:' && page.host === url.host && prefix && url.pathname.startsWith(prefix)) {
        parts = ['dist', 'renderer', ...url.pathname.slice(prefix.length).split('/').map(decodeURIComponent)];
      }
    }
    if (
      parts &&
      parts.every(
        (part) =>
          part &&
          part !== '.' &&
          part !== '..' &&
          !/[\\/:?#]/.test(part) &&
          Array.from(part).every((char) => {
            const code = char.charCodeAt(0);
            return code >= 32 && (code < 127 || code > 159);
          }),
      )
    ) {
      const resource = parts.join('/');
      if (resource.length <= 240) details.resource = resource;
    }
  } catch {}
  return details;
}

export function observeRendererErrors(channel: string) {
  if (typeof window === 'undefined') return;
  const reports = new Map<string, { reportedAt: number; suppressed: number }>();
  let windowStarted = 0,
    windowReports = 0;
  function report(
    kind: 'script' | 'resource' | 'unhandled-rejection',
    target: EventTarget | null,
    scriptFile?: string,
  ) {
    const details = resourceDetails(target, scriptFile);
    const key = [kind, details.resourceType, details.resourceScheme, details.resource].join('|');
    let entry = reports.get(key);
    if (!entry) {
      if (reports.size >= 64) reports.delete(reports.keys().next().value);
      entry = { reportedAt: -Infinity, suppressed: 0 };
      reports.set(key, entry);
    }
    const now = Date.now();
    entry.suppressed++;
    if (now - windowStarted >= 10_000) {
      windowStarted = now;
      windowReports = 0;
    }
    if (now - entry.reportedAt < 10_000 || windowReports >= 30) return;
    ipcRenderer.send(channel, { kind, count: entry.suppressed, ...details });
    windowReports++;
    entry.reportedAt = now;
    entry.suppressed = 0;
  }
  window.addEventListener(
    'error',
    (event) => {
      const script = typeof ErrorEvent !== 'undefined' && event instanceof ErrorEvent;
      report(script ? 'script' : 'resource', event.target, script ? event.filename : undefined);
    },
    true,
  );
  window.addEventListener('unhandledrejection', (event) => report('unhandled-rejection', event.target));
}
