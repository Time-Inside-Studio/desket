const path = require('node:path');
const entries: Record<string, string[]> = require('../../src/desktop/renderer-pages.json');
let windowsRoot: string = path.join(__dirname, '../renderer/windows');

function setDevelopmentRendererRoot(root: string) {
  windowsRoot = root;
}

function rendererPage(file: string): string {
  const group = Object.keys(entries).find(
    (name) => file.endsWith('.html') && entries[name].includes(file),
  );
  if (!group) throw Error('Unknown renderer page: ' + file);
  return path.join(windowsRoot, group, file);
}

module.exports = { rendererPage, setDevelopmentRendererRoot };
