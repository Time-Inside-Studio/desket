const REPOSITORY = 'Time-Inside-Studio/desket';
const URL = 'https://raw.githubusercontent.com/' + REPOSITORY + '/master/announcements/v1.json';

type Announcement = { id: string; revision: number; enabled?: boolean; platforms?: string[]; minVersion?: string; maxVersion?: string; publishedAt?: string; expiresAt?: string; content: Record<string, { title: string; body: string }> };
type Payload = { schemaVersion: number; announcements: Announcement[] };

function compatible(item: Announcement, platform: string, version: string, now = Date.now()) {
  if (item.enabled === false || item.platforms && !item.platforms.includes(platform)) return false;
  if (item.minVersion && version < item.minVersion || item.maxVersion && version > item.maxVersion) return false;
  if (item.publishedAt && Date.parse(item.publishedAt) > now || item.expiresAt && Date.parse(item.expiresAt) <= now) return false;
  return typeof item.id === 'string' && Number.isSafeInteger(item.revision) && item.content && typeof item.content === 'object';
}

function createAnnouncements({ root, platform, version, github }: { root: string; platform: string; version: string; github: { request(url: string, init?: RequestInit): Promise<Response> } }) {
  const fs: typeof import('node:fs') = require('node:fs');
  const path: typeof import('node:path') = require('node:path');
  const file = path.join(root, 'announcements.json');
  let read = () => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) as Payload; } catch { return { schemaVersion: 1, announcements: [] }; }
  };
  async function refresh() {
    const response = await github.request(URL, { headers: { Accept: 'application/json', 'User-Agent': 'Desket' } });
    const payload = await response.json() as Payload;
    if (!payload || payload.schemaVersion !== 1 || !Array.isArray(payload.announcements)) throw Error('announcement-invalid');
    const temp = file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(payload), 'utf8');
    fs.renameSync(temp, file);
    return payload;
  }
  function pending(language: string) {
    const data = read();
    let seen: Record<string, number> = {};
    try { seen = JSON.parse(fs.readFileSync(file + '.seen', 'utf8')); } catch {}
    return data.announcements.filter((item) => compatible(item, platform, version) && seen[item.id] !== item.revision)
      .map((item) => ({ id: item.id, revision: item.revision, ...(item.content[language] ?? item.content[language.split('-')[0]] ?? item.content['zh-CN'] ?? Object.values(item.content)[0]) }));
  }
  function acknowledge(id: string, revision: number) {
    let seen: Record<string, number> = {};
    try { seen = JSON.parse(fs.readFileSync(file + '.seen', 'utf8')); } catch {}
    seen[id] = revision;
    fs.writeFileSync(file + '.seen.tmp', JSON.stringify(seen), 'utf8');
    fs.renameSync(file + '.seen.tmp', file + '.seen');
  }
  return { refresh, pending, acknowledge };
}

module.exports = { createAnnouncements };
