const ModelLog = require('./model-log.cjs');
const { endpoint, chatRequest } = require('./model-transport.cjs');
const { outputLimit, outputBudget } = require('./generation-limits.cjs');
const { generateDialogue } = require('./model-dialogue.cjs');

function createAI({ pack, canon, touchDialogue, mood, logger = ModelLog, now = Date.now }) {
  if (!logger || typeof logger.track !== 'function') throw new TypeError('AI 缺少日志服务');
  if (!pack || typeof pack.read !== 'function') throw new TypeError('AI 缺少角色包');
  for (const [service, methods] of [[canon, ['normalizeContext', 'buildContext', 'validateResponse', 'fallback']],
    [touchDialogue, ['buildPrompt']], [mood, ['instruction', 'table', 'span']]]) {
    if (!service || methods.some(key => typeof service[key] !== 'function')) throw new TypeError('AI 缺少显式角色服务');
  }
  const persona = structuredClone(pack.read('persona')), adapter = pack.manifest.runtime.adapter;
  for (const key of ['roleInstruction', 'evidenceInstruction', 'responseInstruction']) {
    if (typeof persona[key] !== 'string') throw new TypeError('AI 缺少角色人设');
  }

  async function reply(options) {
    const { config, key, signal, timeoutMs = 25000, onAttempt, usageFeature, ...input } = options;
    return logger.track(options.mode === 'touch-library' ? 'touch-library' : 'dialogue',
      { model: config?.model, service: ModelLog.service(config?.baseUrl) }, [key], async trace => {
        const url = endpoint(config.baseUrl, config.provider);
        const result = await generateDialogue({ ...input, config, onResult(value) {
          trace.note({ canon: value });
          options.onResult?.(value);
        } }, {
          now, persona, adapter, canon, mood, touchDialogue, text: require('./reply-text.cjs'),
          note: detail => trace.note(detail),
          selectCollection: (...args) => require('./collection-worldbook.cjs').select(...args),
          decode: (content, onFullText) => require('./dialogue-result.cjs').decode(content, { mood, onFullText }),
          async request(body, onDelta) {
            trace.request(body);
            const routing = (!input.mode || input.mode === 'chat') && config.frontendRouting ? config.frontendRouting : null;
            const send = routing ? require('./model-routing.cjs').requestChat : chatRequest;
            const data = await send(url, { routing, provider: config.provider, key, body, signal, timeoutMs, maxBytes: 256000,
              profile: 'chat', character: pack.manifest.characterId || pack.manifest.name, feature: usageFeature || input.mode || 'chat',
              trace, hasImages: !!input.images?.length, onAttempt, onDelta });
            trace.response(ModelLog.visible(data));
            trace.note({ finish: data?.choices?.[0]?.finish_reason, usage: data?.usage });
            return data;
          },
        });
        trace.end('success', result);
        return result;
      });
  }
  async function replyTurn(options) {
    const result = await reply({ ...options, structured: true });
    return typeof result === 'string' ? { text: result, presentation: null, diagnostic: { reason: 'canonical-replacement' } } : result;
  }
  return { endpoint, reply, replyTurn, outputLimit, outputBudget, validateCanonResponse: (...args) => canon.validateResponse(...args) };
}
module.exports = { createAI, endpoint, outputLimit, outputBudget };
