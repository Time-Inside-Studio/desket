// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const fs = require('node:fs');
const path = require('node:path').posix;
const { createHash } = require('node:crypto');
const entries = require('../src/electron/renderer-pages.json');
const pages = require('./renderer-window-pages.cts');

const outputRoot = 'dist/renderer/windows';

function registeredFiles(group, target = 'development') {
  const files = entries[group];
  if (!files) throw Error('Unknown renderer group: ' + group);
  const omitted = target === 'mygo'
    ? new Set(['empty-library.html', 'pet.html', 'toolbar.html'])
    : target === 'electron-release' ? new Set(['empty-library.html']) : new Set();
  return files.filter(file => !omitted.has(file));
}

function outputReference(source, output, reference, files) {
  if (/^(?:[a-z][a-z0-9+.-]*:|[/?#])/i.test(reference)) return reference;
  const [pathname, suffix = ''] = reference.split(/(?=[?#])/s, 2);
  const target = path.normalize(path.join(path.dirname(source), pathname));
  if (target.startsWith('src/')) {
    const local = target.slice(4);
    if (!files.has(local)) throw Error('Unregistered renderer asset: ' + target + ' from ' + source);
    return reference;
  }
  if (!target.startsWith('assets/') && !target.startsWith('dist/renderer/')) {
    throw Error('Unsupported renderer asset: ' + target + ' from ' + source);
  }
  const rebased = path.relative(path.dirname(output), target);
  return (rebased.startsWith('.') ? rebased : './' + rebased) + suffix;
}

function renderPage(page, resolve) {
  const {
    title, policy, viewport = 'width=device-width,initial-scale=1',
    mount = 'window-view', bodyClass, styles = [], inlineStyles = [],
    headScripts = [], scripts = [], moduleScript,
  } = page;
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    ...(viewport ? [`<meta name="viewport" content="${viewport}">`] : []),
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    `<title>${title}</title>`,
    ...styles.map((src) => `<link rel="stylesheet" href="${resolve(src)}">`),
    ...headScripts.map((src) => `<script defer src="${resolve(src)}"></script>`),
    ...inlineStyles.map((css) => `<style>${css}</style>`),
    '</head>',
    bodyClass ? `<body class="${bodyClass}">` : '<body>',
    `<div id="${mount}"></div>`,
    ...scripts.map((src) => `<script src="${resolve(src)}"></script>`),
    ...(moduleScript ? [`<script type="module" src="${resolve(moduleScript)}"></script>`] : []),
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

function developmentPolicy(policy, origin) {
  const directives = new Map();
  for (const rule of policy.split(';')) {
    const [name, ...sources] = rule.trim().split(/\s+/);
    if (name) directives.set(name, sources.join(' '));
  }
  for (const name of ['script-src', 'style-src', 'font-src', 'img-src', 'connect-src']) {
    const sources = directives.get(name) ?? directives.get('default-src') ?? "'self'";
    const extra = name === 'connect-src' ? origin + ' ' + origin.replace('http:', 'ws:') : origin;
    directives.set(name, sources === "'none'" ? extra : sources + ' ' + extra);
  }
  return [...directives].map(([name, value]) => name + ' ' + value).join('; ');
}

function developmentPage(page, origin) {
  const bundle = /^(?:\.\.\/)+dist\/renderer\/(.+\.js)$/;
  const entry = [...(page.headScripts ?? []), ...(page.scripts ?? []), page.moduleScript].find((ref) => bundle.test(ref ?? ''));
  const resolve = (reference) => reference && reference.replace(bundle, (_, file) => origin + '/' + file);
  return {
    ...page,
    policy: developmentPolicy(page.policy, origin),
    styles: (page.styles ?? []).map((reference) =>
      /^(?:\.\.\/)+dist\/renderer\/(?:platform\/(?:window-ui|platform-ui)|scene-ui\/workshop-ui)\.css$/.test(reference)
        ? resolve(entry).replace(/\.js$/, '.css')
        : reference,
    ),
    headScripts: (page.headScripts ?? []).map(resolve),
    scripts: (page.scripts ?? []).map(resolve),
    moduleScript: resolve(page.moduleScript),
  };
}

function windowAssets(group, root, development, appRoot = root, target = 'development') {
  const allPages = registeredFiles(group).filter(file => file.endsWith('.html'));
  const registered = registeredFiles(group, target);
  const files = new Set(registered);
  const windowPages = pages[group];
  const registeredPages = registered.filter((file) => file.endsWith('.html'));
  if (allPages.length !== Object.keys(windowPages).length ||
      allPages.some((file) => !Object.hasOwn(windowPages, file))) {
    throw Error('Renderer page definitions differ from registration: ' + group);
  }
  const artifacts = new Map();
  for (const file of files) {
    const source = 'src/' + file;
    const destination = path.join(development?.outputRoot ?? outputRoot, group, file);
    const resolve = (reference) => outputReference(source, destination, reference, files);
    let text;
    if (Object.hasOwn(windowPages, file)) {
      const page = windowPages[file];
      text = renderPage(development ? developmentPage(page, development.origin) : page, resolve);
    } else if (file.endsWith('.js')) {
      text = development ? development.readScript(file) : fs.readFileSync(path.join(appRoot, 'dist/runtime', file), 'utf8');
    } else {
      const projectFile = path.join('src/renderer', group, file);
      const input = fs.existsSync(path.join(root, projectFile)) ? projectFile : source;
      text = fs.readFileSync(path.join(root, input), 'utf8');
    }
    if (file.endsWith('.html') || file.endsWith('.css')) {
      text = text.replace(/(url\(\s*)(["']?)([^"'()\s]+)\2(\s*\))/gi, (_, start, quote, url, end) =>
        start + quote + resolve(url) + quote + end);
    }
    if (file.endsWith('.js')) {
      // These classic scripts construct local art URLs relative to the page.
      text = text.replace(/(["'`])((?:\.\.\/)+assets\/)/g, (_, quote, prefix) =>
        quote + resolve(prefix).replace(/\/?$/, '/'));
    }
    artifacts.set(file, text);
  }
  const index = {
    formatVersion: 1,
    pages: registeredPages,
    files: Object.fromEntries([...artifacts].map(([file, text]) =>
      [file, createHash('sha256').update(text).digest('hex')])),
  };
  artifacts.set('manifest.json', JSON.stringify(index, null, 2) + '\n');
  return artifacts;
}

module.exports = { registeredFiles, windowAssets };
