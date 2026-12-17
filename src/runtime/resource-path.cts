function relativeFile(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 500 || /[\\:#?%\x00-\x1f]/.test(value) || value.split('/').some(part => !part || part === '.' || part === '..')) {
    throw Error('Invalid character resource path: ' + String(value).slice(0, 100));
  }
  return value;
}

module.exports = { relativeFile };
