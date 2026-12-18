const fs = require('node:fs');

function media() {
  return Reflect.get(globalThis, Symbol.for('desket.host'))?.media;
}

function url(file, type, bytes = fs.readFileSync(file), valid?) {
  const service = media();
  return service ? service.url(file, type, bytes, valid) : `data:${type};base64,${bytes.toString('base64')}`;
}

function response(file, type) {
  const headers = { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' };
  return media()?.response(file, headers) ?? new Response(fs.readFileSync(file), { headers });
}

module.exports = { url, response };
