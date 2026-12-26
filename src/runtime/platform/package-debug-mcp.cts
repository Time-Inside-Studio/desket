const { createServer }: typeof import('node:http') = require('node:http');
const { randomBytes, timingSafeEqual }: typeof import('node:crypto') = require('node:crypto');
const { createInterface }: typeof import('node:readline') = require('node:readline');
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

type Fields = Record<string, any>;
type Call = (name: string, args: Fields, signal?: AbortSignal) => Promise<any>;
const string = { type: 'string' };
const object = { type: 'object' };
const number = { type: 'number', minimum: 0, maximum: 100 };
function tool(name: string, description: string, properties: Fields = {}, required: string[] = []) {
  return { name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false } };
}
const tools = [
  tool('open_project', 'Open character and optional collection author projects, with up to three peers', { character: string, collection: string, peers: { type: 'array', maxItems: 3, items: { type: 'object', properties: { character: string, collection: string }, required: ['character'], additionalProperties: false } } }, ['character']),
  tool('get_status', 'Read the current development session and project revision'),
  tool('reload_project', 'Validate the changed project and adopt the next valid resource revision'),
  tool('set_context', 'Set a story node, appearance, scene, care values, virtual time, history and preferences', { node: { type: ['string', 'null'] }, settings: object, scene: string, hunger: number, energy: number, cleanliness: number, spoilers: { type: 'boolean' }, time: { type: 'integer' }, preferences: object, history: { type: 'array', items: { type: 'object', properties: { role: { enum: ['user','assistant'] }, content: string }, required: ['role','content'] } } }),
  tool('inspect_context', 'Assemble the actual model input and selection trace offline', { text: string }, ['text']),
  tool('send_message', 'Send a real model request using the locally configured development model', { text: string }, ['text']),
  tool('trigger_interaction', 'Run a local care action or touch interaction', { action: string, part: string }),
  tool('get_trace', 'Read a trace within this development session', { id: string }),
  tool('get_preview', 'Read the rendered character layers and latest reply'),
  tool('sample_appearance', 'Sample the actual expression and layer selection at a test time', { settings: object, elapsed: { type: 'number', minimum: 0, maximum: 60000 }, emotion: string, text: string, sleeping: { type: 'boolean' } }),
  tool('list_voices', 'List the current character package voice assets'),
  tool('verify_shared_core', 'Run deterministic shared Core checks for role dialogue, state, interaction and appearance'),
  tool('get_voice', 'Read a declared default or stage voice asset', { id: string, kind: { enum: ['default','stage'] } }, ['id']),
  tool('group_test', 'Inspect group prompts or generate one turn for each selected character', { topic: string, text: string, generate: { type: 'boolean' } }, ['topic','text']),
  tool('replay', 'Replay a version 1 suite against the current project revision and optionally compare a previous report', { suite: object, baseline: object }, ['suite']),
  tool('reset_session', 'Reset temporary chat, context and interaction state'),
  tool('close_project', 'Release the current project and test session'),
];

function validToken(actual: string | undefined, expected: string) {
  const a = Buffer.from(actual || ''), b = Buffer.from('Bearer ' + expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function startBridge(call: Call) {
  const token = randomBytes(32).toString('hex');
  const allowed = new Set(tools.filter(row => !['open_project','close_project'].includes(row.name)).map(row => row.name));
  const server: Server = createServer(async (request, response) => {
    const send = (status: number, value: unknown) => { response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(value)); };
    if (request.method !== 'POST' || request.url !== '/debug' || request.headers.origin || !validToken(request.headers.authorization, token)) { send(403, { error: 'Access denied' }); return; }
    const controller = new AbortController();
    response.on('close', () => controller.abort());
    try {
      const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of request) { size += chunk.length; if (size > 65536) { send(413, { error: 'Request too large' }); return; } chunks.push(chunk); }
      const { name, args = {} } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!allowed.has(name) || !args || typeof args !== 'object' || Array.isArray(args)) { send(400, { error: 'Invalid tool' }); return; }
      send(200, { result: await call(name, args, controller.signal) });
    } catch (error) { if (!response.destroyed) send(400, { error: (error as Error).message }); }
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { endpoint: 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/debug', token, close() { server.close(); server.closeAllConnections(); } };
}

function bridgeClient(endpoint: string, token: string): Call {
  const url = new URL(endpoint);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.pathname !== '/debug' || url.username || url.password || url.search || url.hash || !/^[a-f0-9]{64}$/.test(token)) throw Error('Invalid development connection');
  return async (name, args, signal) => {
    const response = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }), signal, redirect: 'error' });
    const data = await response.json() as Fields;
    if (!response.ok) throw Error(data.error || 'Development connection failed');
    return data.result;
  };
}

async function serveMcp(call: Call, attached = false) {
  const available = attached ? tools.filter(row => !['open_project', 'close_project'].includes(row.name)) : tools;
  const requests = new Map<string | number, AbortController>();
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const pending = new Set<Promise<void>>();
  let initialized = false;
  const send = (value: unknown) => { process.stdout.write(JSON.stringify(value) + '\n'); };
  async function receive(line: string) {
    let request: Fields;
    try { request = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
    if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') { send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } }); return; }
    const { id, method, params } = request;
    if (method === 'notifications/cancelled') { requests.get(params?.requestId)?.abort(); return; }
    if (method === 'notifications/initialized') { initialized = true; return; }
    if (id === undefined) return;
    const result = (value: unknown) => send({ jsonrpc: '2.0', id, result: value });
    const error = (code: number, message: string) => send({ jsonrpc: '2.0', id, error: { code, message } });
    if (method === 'initialize') { result({ protocolVersion: ['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(params?.protocolVersion) ? params.protocolVersion : '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'desket-package-debug', version: '1.0.0' } }); return; }
    if (method === 'ping') { result({}); return; }
    if (!initialized) { error(-32000, 'Server is initializing'); return; }
    if (method === 'tools/list') { result({ tools: available }); return; }
    if (method !== 'tools/call') { error(-32601, 'Method not found'); return; }
    if (!available.some(row => row.name === params?.name) || (params.arguments !== undefined && (!params.arguments || typeof params.arguments !== 'object' || Array.isArray(params.arguments)))) { error(-32602, 'Invalid tool or arguments'); return; }
    const controller = new AbortController(); requests.set(id, controller);
    try {
      const value = await call(params.name, params.arguments || {}, controller.signal);
      result({ content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value });
    } catch (e) { result({ isError: true, content: [{ type: 'text', text: (e as Error).message }] }); }
    finally { requests.delete(id); }
  }
  for await (const line of lines) {
    const task = receive(line); pending.add(task); void task.finally(() => pending.delete(task));
  }
  for (const controller of requests.values()) controller.abort();
  await Promise.allSettled(pending);
}

module.exports = { serveMcp, startBridge, bridgeClient };
