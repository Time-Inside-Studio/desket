const { chatRequest, streamChatRequest } = require('./model-transport.cjs');
const { eligible, createModelRouter } = require('./core-model-routing.cjs');
const route = createModelRouter();

async function requestChat(baseUrl, { routing, body, key, signal, timeoutMs = 25000, onDelta, onAttempt, ...options }) {
  const timeout = AbortSignal.timeout(timeoutMs);
  signal = AbortSignal.any([timeout, ...[signal].filter(Boolean)]);
  const primary = { baseUrl, provider: options.provider || 'chat', key, model: body.model, maxOutputTokens: body.max_tokens };
  return route({
    primary,
    routing, body, hasImages: options.hasImages, timeoutMs, signal, timeout, onAttempt, onDelta,
    trace: (attempts, actualModel) => options.trace?.note({ routing: { attempts }, ...(actualModel ? { actualModel } : {}) }),
    request(candidate, plan, delta) {
      const send = plan.streaming ? streamChatRequest : chatRequest;
      // A compatible fallback can still follow the JSON instructions without schema support.
      if (candidate !== primary && (candidate.provider || 'chat') === 'chat' && plan.body.response_format?.json_schema?.name === 'desket_dialogue') {
        delete plan.body.response_format;
      }
      return send(candidate.baseUrl, { ...options, provider: candidate.provider || 'chat', profile: 'chat',
        body: plan.body, key: candidate.key, signal, timeoutMs: plan.timeoutMs, onDelta: delta });
    },
  }, {
    now: Date.now,
    service: url => require('./model-log.cjs').service(url),
    wait: delay => new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(Error('已取消这次对话。')); };
      const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, delay);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    }),
  });
}

module.exports = { requestChat, eligible };
