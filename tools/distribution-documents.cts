const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const { AUTHOR_DOCS }: { AUTHOR_DOCS: Set<string> } = require('./package-privacy.cts');

function verifyDocuments(root: string, authorKit = false) {
  const files = new Set([...AUTHOR_DOCS].map(file => authorKit ? file : `docs/${file}`));
  if (!authorKit) {
    files.add('README.md');
    if (fs.existsSync(path.join(root, 'README.en.md'))) files.add('README.en.md');
  }
  const guides = new Map<string, string>();
  const examples = new Set<string>();
  for (const file of files) {
    const absolute = path.join(root, file);
    const stat = fs.lstatSync(absolute);
    if (!stat.isFile() || !stat.size) throw Error(`Missing distribution file: ${file}`);
    if (file.endsWith('.md')) guides.set(file, fs.readFileSync(absolute, 'utf8'));
    const sample = file.match(/(?:^|\/)package-examples\/([^/]+)\/manifest\.json$/);
    if (sample) {
      const payload = path.posix.dirname(file) + '/payload/';
      if (![...files].some(entry => entry.startsWith(payload))) throw Error(`Missing payload: ${file}`);
      examples.add(sample[1]);
    }
  }
  const visited = new Set<string>();
  function visit(file: string) {
    if (visited.has(file)) return;
    const text = guides.get(file);
    if (text === undefined) return;
    visited.add(file);
    for (const match of text.matchAll(/\]\(([^)]+)\)/g)) {
      if (/^(?:https?:|mailto:)/i.test(match[1])) continue;
      const [location, anchor] = match[1].split('#').map(decodeURIComponent);
      const target = location ? path.posix.join(path.posix.dirname(file), location) : file;
      if (!files.has(target)) throw Error(`Broken link in ${file}: ${match[1]}`);
      if (anchor && guides.has(target)) {
        const headings = guides.get(target)!.match(/^#{1,6}\s+.+$/gm) || [];
        const slugs = headings.map(heading => heading.replace(/^#+\s+/, '').toLowerCase()
          .replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-'));
        if (!slugs.includes(anchor.toLowerCase())) throw Error(`Broken heading in ${file}: ${match[1]}`);
      }
      visit(target);
    }
  }
  if (authorKit) {
    for (const file of guides.keys()) visit(file);
  } else {
    visit('README.md');
    for (const file of guides.keys()) if (!visited.has(file)) throw Error(`Unreachable guide: ${file}`);
  }
  return { documents: guides.size, authorFiles: AUTHOR_DOCS.size, examples: examples.size };
}

module.exports = { verifyDocuments };
