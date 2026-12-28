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

  const rejectedTools = new Set<string>();
  const rejectedFormat = new Set<string>();
  async function reply(options) {
    const { config, key, signal, timeoutMs = 25000, onAttempt, usageFeature, ...input } = options;
    return logger.track(options.mode === 'touch-library' ? 'touch-library' : 'dialogue',
      { model: config?.model, service: ModelLog.service(config?.baseUrl) }, [key], async trace => {
        const url = endpoint(config.baseUrl, config.provider);
        const target = JSON.stringify([url, config.model]);
        const deadline = now() + timeoutMs;
        let searching = false;
        const attempts = [];
        const scopedTrace = { ...trace, note(detail) {
          if (!detail.routing) return trace.note(detail);
          trace.note({ ...detail, routing: { attempts: [...attempts, ...detail.routing.attempts] } });
          if (detail.actualModel) attempts.push(...detail.routing.attempts);
        }};
        const result = await generateDialogue({ ...input,
          config: rejectedTools.has(target) ? { ...config, allowSearch:false } : config, onResult(value) {
          trace.note({ canon: value });
          options.onResult?.(value);
        } }, {
          now, active: () => !signal?.aborted, current: options.current, searchMemory: options.searchMemory, persona, adapter, canon, mood, touchDialogue, text: require('./reply-text.cjs'),
          note(detail) {
            if (detail.searchFallback) rejectedTools.add(target);
            trace.note(detail);
          },
          selectCollection: (...args) => require('./collection-worldbook.cjs').select(...args),
          decode: (content, onFullText) => require('./dialogue-result.cjs').decode(content, { mood, onFullText }),
          async request(body, onDelta) {
            searching ||= !!body.tools;
            // Keep tool arguments, private references and provider reasoning out of detailed traces.
            if (!config.realityContext && !searching && !config.archive && !config.unsentReply) trace.request(body);
            const route = (!input.mode || input.mode === 'chat') && config.frontendRouting ? config.frontendRouting : null;
            // Keep returned references bound to the same provider. Ordinary turns may still fail over.
            const routing = searching && !body.tools ? { ...route, failover:false } : route;
            const remaining = deadline - now();
            if (remaining <= 0) throw Error('等待回复超时');
            const send = routing ? require('./model-routing.cjs').requestChat : chatRequest;
            const submit = payload => send(url, { routing, provider: config.provider, key, body: payload, signal,
              timeoutMs: Math.max(1, deadline - now()), maxBytes: 256000, profile: 'chat',
              character: pack.manifest.characterId || pack.manifest.name, feature: usageFeature || input.mode || 'chat',
              trace: searching ? scopedTrace : trace, hasImages: !!input.images?.length, onAttempt, onDelta });
            const chatFormat = (!config.provider || config.provider === 'chat') && body.response_format;
            const payload = chatFormat && rejectedFormat.has(target) ? { ...body, response_format: undefined } : body;
            let data;
            try {
              data = await submit(payload);
            } catch (error) {
              if (!chatFormat || !payload.response_format || body.tools || ![400,422].includes(error.httpStatus) ||
                  signal?.aborted || now() >= deadline || options.current?.() === false) throw error;
              data = await submit({ ...body, response_format: undefined });
              rejectedFormat.add(target);
            }
            if (!config.realityContext && !searching && !config.unsentReply) trace.response(ModelLog.visible(data));
            trace.note({ finish: data?.choices?.[0]?.finish_reason, usage: data?.usage });
            return data;
          },
        });
        trace.end('success', config.realityContext || searching || config.unsentReply ? undefined : result);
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
