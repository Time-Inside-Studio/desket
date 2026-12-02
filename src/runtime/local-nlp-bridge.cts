// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FORMAT = 'desket-local-nlp';
const VERSION = 1;
const EXTENSION_DIR = path.join('extensions', 'local-nlp');
const MANIFEST_FILE = 'manifest.json';

function sha256File(file) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}

function manifestError(code, message) {
  return Object.assign(new Error(message), { code });
}

function resolveContained(root, rel) {
  if (typeof rel !== 'string' || !rel.trim() || path.isAbsolute(rel) || rel.includes('\0')) {
    throw manifestError('invalid-path', '扩展入口路径无效');
  }
  const base = path.resolve(root);
  const full = path.resolve(base, rel);
  if (full !== base && !full.startsWith(base + path.sep)) {
    throw manifestError('invalid-path', '扩展入口越界');
  }
  if (fs.existsSync(full) && fs.lstatSync(full).isSymbolicLink()) {
    throw manifestError('invalid-path', '扩展入口不能包含符号链接');
  }
  return full;
}

function validateManifest(raw, extensionRoot) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw manifestError('invalid-manifest', '本地 NLP 扩展清单格式无效');
  if (raw.format !== FORMAT || raw.version !== VERSION) throw manifestError('incompatible', '本地 NLP 扩展版本不兼容');
  if (typeof raw.id !== 'string' || !/^[a-z0-9._-]{1,64}$/.test(raw.id)) throw manifestError('invalid-manifest', '扩展标识无效');
  if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 80) throw manifestError('invalid-manifest', '扩展名称无效');
  if (typeof raw.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(raw.sha256)) throw manifestError('invalid-manifest', '扩展校验摘要无效');
  const entry = resolveContained(extensionRoot, raw.entry);
  if (!fs.existsSync(entry)) throw manifestError('missing-entry', '扩展入口文件不存在');
  if (sha256File(entry) !== raw.sha256) throw manifestError('integrity', '扩展入口校验摘要不匹配');
  const cap = raw.capabilities || {};
  return {
    id: raw.id,
    name: raw.name.trim(),
    entry,
    sha256: raw.sha256,
    dimensions: Number.isInteger(raw.dimensions) && raw.dimensions > 0 && raw.dimensions <= 8192 ? raw.dimensions : 0,
    capabilities: {
      tokenize: cap.tokenize === true,
      embed: cap.embed === true,
      vectorIndex: cap.vectorIndex === true,
    },
  };
}

class LocalNLPBridge {
  constructor(userDataRoot) {
    this.root = path.join(path.resolve(userDataRoot), EXTENSION_DIR);
    this.manifestFile = path.join(this.root, MANIFEST_FILE);
    this.engine = null;
    this.manifest = null;
    this.lastError = '';
  }

  inspect() {
    if (!fs.existsSync(this.manifestFile)) {
      return {
        installed: false,
        active: false,
        id: '',
        name: '',
        capabilities: { tokenize: false, embed: false, vectorIndex: false },
        fallback: 'builtin-intl-segmenter',
        error: '',
      };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.manifestFile, 'utf8'));
      const manifest = validateManifest(parsed, this.root);
      this.manifest = manifest;
      this.lastError = '';
      return {
        installed: true,
        active: !!this.engine,
        id: manifest.id,
        name: manifest.name,
        dimensions: manifest.dimensions,
        capabilities: manifest.capabilities,
        fallback: 'builtin-intl-segmenter',
        error: '',
      };
    } catch (error) {
      this.lastError = error.message || '扩展清单无效';
      return {
        installed: true,
        active: false,
        id: '',
        name: '',
        capabilities: { tokenize: false, embed: false, vectorIndex: false },
        fallback: 'builtin-intl-segmenter',
        error: this.lastError,
        errorCode: error.code,
      };
    }
  }

  async ensureLoaded() {
    if (this.engine) return this.engine;
    const status = this.inspect();
    if (!status.installed || status.error || !this.manifest) return null;
    try {
      const mod = require(this.manifest.entry);
      const instance = typeof mod.createEngine === 'function' ? await mod.createEngine({ root: this.root, manifest: this.manifest }) : mod;
      if (!instance || typeof instance !== 'object') throw Error('扩展模块未导出有效引擎');
      this.engine = instance;
      this.lastError = '';
      return this.engine;
    } catch (error) {
      this.lastError = error.message || '扩展加载失败';
      this.engine = null;
      return null;
    }
  }

  async tokenize(text) {
    try {
      const engine = await this.ensureLoaded();
      if (engine && this.manifest?.capabilities.tokenize && typeof engine.tokenize === 'function') {
        const result = await engine.tokenize(String(text || ''));
        if (Array.isArray(result)) return result;
      }
    } catch (error) {
      this.lastError = error.message || '外置分词调用失败';
      this.engine = null;
    }
    return require('./memory-search.cjs').tokens(text);
  }

  async embed(texts, signal) {
    const engine = await this.ensureLoaded();
    if (!engine || !this.manifest?.capabilities.embed || typeof engine.embed !== 'function') {
      return null;
    }
    try {
      const vectors = await engine.embed(texts, signal);
      if (!Array.isArray(vectors) || vectors.length !== texts.length) return null;
      return vectors.map((v) => (v instanceof Float32Array ? v : Float32Array.from(v)));
    } catch (error) {
      if (signal?.aborted) throw error;
      this.lastError = error.message || '外置向量编码失败';
      this.engine = null;
      return null;
    }
  }

  async dispose() {
    if (this.engine && typeof this.engine.dispose === 'function') {
      try {
        await this.engine.dispose();
      } catch {}
    }
    this.engine = null;
  }
}

module.exports = { FORMAT, VERSION, EXTENSION_DIR, MANIFEST_FILE, validateManifest, LocalNLPBridge };
