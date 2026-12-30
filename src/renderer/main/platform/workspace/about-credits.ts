export type AboutRepository = {
  id: string;
  label: string;
  url: string;
  display: string;
};

export type AboutPerson = {
  name: string;
  github: string;
  email: string;
  profileUrl: string;
  role?: string;
  showEmail?: boolean;
};

export type AboutOpenSourceProject = {
  name: string;
  url: string;
};

export const ABOUT_REPOSITORIES: readonly AboutRepository[] = [
  {
    id: 'core',
    label: 'Desket Core',
    url: 'https://github.com/Time-Inside-Studio/desket-core',
    display: 'Time-Inside-Studio/desket-core',
  },
  {
    id: 'pc',
    label: 'Desket (for Windows / macOS)',
    url: 'https://github.com/Time-Inside-Studio/desket',
    display: 'Time-Inside-Studio/desket',
  },
  {
    id: 'pocket-android',
    label: 'Desket Pocket (for Android)',
    url: 'https://github.com/Time-Inside-Studio/desket-pocket-android',
    display: 'Time-Inside-Studio/desket-pocket-android',
  },
  {
    id: 'pocket-apple',
    label: 'Desket Pocket (for iOS / iPadOS)',
    url: 'https://github.com/Time-Inside-Studio/desket-pocket-apple',
    display: 'Time-Inside-Studio/desket-pocket-apple',
  },
];

export const ABOUT_AUTHORS: readonly AboutPerson[] = [
  {
    name: '霜叶渔火',
    github: 'shuangyeyuhuo',
    email: 'colour_sy@qq.com',
    profileUrl: 'https://github.com/shuangyeyuhuo',
    role: '初版文治桌宠 & 产品设计',
  },
  {
    name: '玖叁',
    github: 'colour93',
    email: 'x@fur93.icu',
    profileUrl: 'https://github.com/colour93',
    role: '工程化开发',
  },
  {
    name: '阿泰',
    github: 'torahiko',
    email: 'srkgou@gmail.com',
    profileUrl: 'https://github.com/torahiko',
    role: '协助开发',
  },
];

export const ABOUT_SPECIAL_THANKS: readonly AboutPerson[] = [
  {
    name: 'Kaito',
    github: 'Ishikawa-Kaito',
    email: 'x@ikaito.icu',
    profileUrl: 'https://github.com/Ishikawa-Kaito',
    showEmail: false,
  },
];

export const ABOUT_DEEP_TESTERS: readonly string[] = ['Kaito', 'Adrain', 'Emergence', '懷念', '熊岂'];

export const ABOUT_TESTERS: readonly string[] = ['咲伊', '小恨同学', '天门冬氨酸', '接與', '浣', 'a9', '黯'];

// Sorted by total Afdian support amount descending; usernames only.
export const ABOUT_AFDIAN_SUPPORTERS: readonly string[] = [
  '香草草莓蛋糕',
  '百里胖胖',
  'TIGERni',
  'ink',
  '幕晨',
  '打个盹儿工作室',
  '江屿',
];

export const ABOUT_OPEN_SOURCE_PROJECTS: readonly AboutOpenSourceProject[] = [
  { name: 'React', url: 'https://react.dev' },
  { name: 'Go', url: 'https://go.dev' },
  { name: 'MyGo', url: 'https://github.com/egoist/mygo' },
  { name: 'Rsbuild', url: 'https://rsbuild.dev' },
  { name: 'Tailwind CSS', url: 'https://tailwindcss.com' },
  { name: 'Radix UI', url: 'https://www.radix-ui.com' },
  { name: 'Lucide', url: 'https://lucide.dev' },
  { name: 'i18next', url: 'https://www.i18next.com' },
  { name: 'Lottie', url: 'https://airbnb.io/lottie' },
  { name: 'Vercel AI SDK', url: 'https://ai-sdk.dev' },
  { name: 'QuickJS', url: 'https://bellard.org/quickjs' },
  { name: 'AntV G6', url: 'https://g6.antv.antgroup.com' },
  { name: '3d-force-graph', url: 'https://github.com/vasturiano/3d-force-graph' },
  { name: 'Zod', url: 'https://zod.dev' },
];

const AVATAR_CACHE_PREFIX = 'desket.about-avatar.v1:';
const AVATAR_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const AVATAR_FETCH_TIMEOUT_MS = 6000;
const MAX_CACHED_DATA_URL_LENGTH = 256 * 1024;

type CachedAvatar = {
  src: string;
  source: 'gravatar' | 'github';
  cachedAt: number;
};

const memoryAvatarCache = new Map<string, CachedAvatar>();
const inflightAvatarRequests = new Map<string, Promise<string | null>>();

function isValidAvatarSrc(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (value.startsWith('data:image/') ||
      value.startsWith('https://www.gravatar.com/') ||
      value.startsWith('https://github.com/') ||
      value.startsWith('https://avatars.githubusercontent.com/'))
  );
}

function readCachedAvatar(key: string): CachedAvatar | null {
  const inMemory = memoryAvatarCache.get(key);
  if (inMemory) return inMemory;
  try {
    const raw = window.localStorage.getItem(AVATAR_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedAvatar> & { dataUrl?: unknown };
    const candidateSrc = parsed.src ?? parsed.dataUrl;
    if (
      isValidAvatarSrc(candidateSrc) &&
      (parsed.source === 'gravatar' || parsed.source === 'github') &&
      typeof parsed.cachedAt === 'number'
    ) {
      const entry: CachedAvatar = {
        src: candidateSrc,
        source: parsed.source,
        cachedAt: parsed.cachedAt,
      };
      memoryAvatarCache.set(key, entry);
      return entry;
    }
  } catch {
    return null;
  }
  return null;
}

function writeCachedAvatar(key: string, entry: CachedAvatar): void {
  memoryAvatarCache.set(key, entry);
  if (entry.src.startsWith('data:') && entry.src.length > MAX_CACHED_DATA_URL_LENGTH) return;
  try {
    window.localStorage.setItem(AVATAR_CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors; in-memory cache remains active.
  }
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function fetchImageAsDataUrl(url: string, signal?: AbortSignal): Promise<string | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), AVATAR_FETCH_TIMEOUT_MS);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener('abort', forwardAbort, { once: true });
  try {
    const response = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      cache: 'force-cache',
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/') || blob.size === 0) return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

export function getCachedPersonAvatar(person: AboutPerson): string | null {
  return readCachedAvatar(person.github)?.src ?? null;
}

export async function resolvePersonAvatar(person: AboutPerson, signal?: AbortSignal): Promise<string | null> {
  const cacheKey = person.github;
  const cached = readCachedAvatar(cacheKey);
  if (cached && Date.now() - cached.cachedAt < AVATAR_CACHE_TTL_MS) {
    return cached.src;
  }

  const inflight = inflightAvatarRequests.get(cacheKey);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const normalizedEmail = person.email.trim().toLowerCase();
      if (normalizedEmail && window.crypto?.subtle) {
        const hash = await sha256Hex(normalizedEmail);
        const gravatarUrl = `https://www.gravatar.com/avatar/${hash}?s=128&d=404`;
        const gravatarDataUrl = await fetchImageAsDataUrl(gravatarUrl, signal);
        if (gravatarDataUrl) {
          writeCachedAvatar(cacheKey, { src: gravatarDataUrl, source: 'gravatar', cachedAt: Date.now() });
          return gravatarDataUrl;
        }
      }

      if (signal?.aborted) return cached?.src ?? null;

      // github.com/<user>.png responds with a 302 lacking Access-Control-Allow-Origin,
      // so fetch() in WebView fails CORS. Return the URL directly for <img> loading.
      const githubUrl = `https://github.com/${encodeURIComponent(person.github)}.png?size=128`;
      writeCachedAvatar(cacheKey, { src: githubUrl, source: 'github', cachedAt: Date.now() });
      return githubUrl;
    } finally {
      inflightAvatarRequests.delete(cacheKey);
    }
  })();

  inflightAvatarRequests.set(cacheKey, task);
  return task;
}
