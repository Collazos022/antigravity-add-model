import { Writable } from 'node:stream';
import type { ServerResponse } from 'node:http';
import type { CustomModel } from './proxy';
import { runCustomModelRequest } from './proxy/customRequest';

/**
 * Output budget for "Test generation". Reasoning models (for example Qwen3 or
 * DeepSeek-R1 behind llama.cpp) spend tokens on reasoning before the answer, so a
 * tiny budget fails them even though they work in chat (issue #42). Other models
 * still stop after replying "OK", so the larger limit does not raise their cost.
 */
export const GENERATION_PROBE_OUTPUT_TOKENS = 1024;

/** A bounded response sink exercises the real request path without opening another listening port. */
class ProbeResponse extends Writable {
  statusCode = 200;
  headersSent = false;
  bytes = 0;
  writeHead(status: number) {
    this.statusCode = status;
    this.headersSent = true;
    return this;
  }
  _write(chunk: Buffer, _encoding: BufferEncoding, done: (error?: Error | null) => void) {
    this.bytes += chunk.length;
    if (this.bytes > 256 * 1024) return done(new Error('Generation test response exceeds limit'));
    done();
  }
}

const LOCAL_PROBE_PROVIDERS = new Set(['ollama', 'lmstudio', 'llamacpp', 'vllm', 'localai', 'tabby', 'textgen', 'litellm', 'aphrodite']);

/** Explicitly invoked only. One short generation; no retries, tools, user prompt or fallback models. */
export async function runGenerationProbe(input: CustomModel) {
  const startedAt = Date.now();
  const response = new ProbeResponse();
  response.on('error', () => {});
  const isLocal =
    LOCAL_PROBE_PROVIDERS.has((input.provider || '').toLowerCase()) ||
    /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::|\/|$)/i.test(input.apiUrl || '');
  // Los modelos locales (7B/14B en Ollama) necesitan hasta 120 s para cargar en frío en VRAM/RAM.
  const probeTimeoutMs = isLocal ? 120_000 : 30_000;
  const model = {
    ...input,
    enabled: true,
    maxRetries: 0,
    fallbackModels: [],
    timeout: probeTimeoutMs,
    retryBudgetMs: probeTimeoutMs,
    maxOutputTokens: GENERATION_PROBE_OUTPUT_TOKENS,
    extraBody: undefined,
    thinkingBudget: undefined,
    circuitBreaker: { enabled: false },
  } as CustomModel;
  await runCustomModelRequest(
    response as unknown as ServerResponse,
    model,
    {
      contents: [{ role: 'user', parts: [{ text: 'Reply with OK.' }] }],
      generationConfig: { maxOutputTokens: GENERATION_PROBE_OUTPUT_TOKENS },
    },
    false,
    [model],
    false,
    'generation-test',
  );
  if (response.statusCode < 200 || response.statusCode >= 300 || response.errored) {
    const hint =
      response.statusCode === 429
        ? 'Límite de tasa alcanzado (HTTP 429). Espera unos minutos o configura una API key del proveedor.'
        : response.statusCode === 504
          ? isLocal
            ? 'Tiempo de espera agotado (HTTP 504). El modelo local tardó demasiado en cargar en memoria/GPU; verifica Ollama.'
            : 'Tiempo de espera agotado (HTTP 504). El proveedor no respondió a tiempo.'
          : `Generation failed (HTTP ${response.statusCode}). Check model access, provider quota, configuration and the ${GENERATION_PROBE_OUTPUT_TOKENS}-token test output limit.`;
    return {
      success: false,
      status: response.statusCode,
      error: hint,
    };
  }
  return {
    success: true,
    status: response.statusCode,
    message: `Generation succeeded (HTTP ${response.statusCode}, ${Date.now() - startedAt} ms).`,
  };
}
