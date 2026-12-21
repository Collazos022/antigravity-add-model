import { afterEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';

type Deferred = {
  payload: Record<string, unknown>;
  resolve: (value: Record<string, unknown>) => void;
};

type CustomModelStub = {
  name: string;
  displayName: string;
  provider: string;
  contextWindow?: number;
};

const openDoms: JSDOM[] = [];
const idA = '11111111-1111-4111-8111-111111111111';
const idB = '22222222-2222-4222-8222-222222222222';

const defaultModels: CustomModelStub[] = [
  { name: 'models/opencode/big-pickle', displayName: 'OpenCode: Big Pickle', provider: 'opencode', contextWindow: 128_000 },
  { name: 'models/openrouter/free', displayName: 'OpenRouter: Free Models Router', provider: 'openrouter', contextWindow: 128_000 },
  { name: 'models/ollama/gemma4:latest', displayName: 'Google: Gemma 4 e4b (Local)', provider: 'ollama', contextWindow: 131_072 },
];

const composer242 = (modelLabel: string, withNativeIndicator = true) =>
  '<div data-testid="agent-input-box"><textarea></textarea>' +
  '<div class="left-controls">' +
  '<button id="add-ctx" data-testid="add-context-button" aria-label="Agregar contexto"><svg><circle cx="10" cy="10" r="8"/></svg>+</button>' +
  `<button data-testid="model-selector-trigger">${modelLabel}</button>` +
  '</div>' +
  '<div class="right-controls">' +
  '<button aria-label="Permisos del agente">Turbo</button>' +
  '<button id="voice-btn" aria-label="Grabar audio"><svg><path d="M12 2v20"/></svg></button>' +
  (withNativeIndicator
    ? '<button id="native-ctx" aria-label="Indicador de contexto y cuota"><svg><circle cx="10" cy="10" r="7"/></svg></button>'
    : '') +
  '<button type="submit" aria-label="Enviar"></button>' +
  '</div></div>';

function setGlobals(dom: JSDOM): void {
  const { window } = dom;
  Object.assign(globalThis, {
    window,
    document: window.document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    MutationObserver: window.MutationObserver,
  });
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 15));
}

async function fixture(
  html: string,
  route = `/c/${idA}`,
  models: CustomModelStub[] = defaultModels,
  providerLimits: Record<string, unknown> = {},
) {
  vi.resetModules();
  const dom = new JSDOM(`<!doctype html><body>${html}</body>`, { url: `http://127.0.0.1${route}` });
  openDoms.push(dom);
  setGlobals(dom);
  const requests: Deferred[] = [];
  const invoke = vi.fn((channel: string, payload?: Record<string, unknown>) => {
    if (channel === 'storage:get-custom-models') return Promise.resolve(models);
    if (channel === 'storage:get-diagnostics') return Promise.resolve({ providerLimits });
    if (channel === 'storage:get-chat-context-usage') {
      return new Promise<Record<string, unknown>>((resolve) => requests.push({ payload: payload || {}, resolve }));
    }
    return Promise.resolve(undefined);
  });
  vi.doMock('electron', () => ({ ipcRenderer: { invoke } }));
  await import('../contextUsagePreload');
  dom.window.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
  await settle();
  return {
    dom,
    requests,
    invoke,
    ring: () => dom.window.document.querySelector('[data-agy-context-ring]') as HTMLButtonElement | null,
    legacyQuotas: () => dom.window.document.querySelectorAll('[data-agy-quota-ring]'),
    tooltip: () => dom.window.document.querySelector('[data-agy-quota-tooltip]') as HTMLDivElement | null,
  };
}

afterEach(() => {
  for (const dom of openDoms.splice(0)) {
    dom.window.dispatchEvent(new dom.window.Event('pagehide'));
    dom.window.close();
  }
  vi.useRealTimers();
  vi.resetModules();
});

describe('Antigravity 2.42+ context indicator', () => {
  it('never injects any sphere for native models in existing chats or fresh new chats', async () => {
    const existing = await fixture(composer242('Gemini Neon Medio', true), `/c/${idA}`);
    expect(existing.ring()).toBeNull();
    expect(existing.legacyQuotas()).toHaveLength(0);
    expect(existing.dom.window.document.getElementById('native-ctx')!.style.display).toBe('');

    const fresh = await fixture(composer242('Gemini Neon Medio', false), '/');
    expect(fresh.ring()).toBeNull();
    expect(fresh.legacyQuotas()).toHaveLength(0);
    expect(fresh.requests).toHaveLength(0);
  });

  it('never replaces the + Add context button and places the external ring right of the voice button', async () => {
    const f = await fixture(composer242('OpenCode: Big Pickle', false), `/c/${idA}`);
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    f.requests[0].resolve({
      conversationId: idA,
      source: 'measured',
      currentTokens: 25_600,
      maxTokens: 128_000,
      promptTokens: 20_000,
      cachedTokens: 4_000,
      outputTokens: 1_200,
      thinkingTokens: 400,
      limitSource: 'configured',
    });
    await settle();

    const addBtn = f.dom.window.document.getElementById('add-ctx')!;
    const voiceBtn = f.dom.window.document.getElementById('voice-btn')!;
    expect(addBtn.style.display).toBe('');
    expect(addBtn.dataset.agyHiddenNative).toBeUndefined();
    expect(f.ring()).not.toBeNull();
    expect(f.ring()!.dataset.nativeSlot).toBe('true');
    expect(voiceBtn.nextElementSibling).toBe(f.ring());
    expect(f.legacyQuotas()).toHaveLength(0);
  });

  it('matches external models even when provider prefix is stripped in the selector label', async () => {
    const f = await fixture(composer242('Gemma 4 e4b', true), `/c/${idA}`);
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    f.requests[0].resolve({
      conversationId: idA,
      source: 'measured',
      currentTokens: 13_107,
      maxTokens: 131_072,
      promptTokens: 12_000,
      outputTokens: 1_107,
      limitSource: 'configured',
    });
    await settle();

    const nativeBtn = f.dom.window.document.getElementById('native-ctx')!;
    expect(nativeBtn.style.display).toBe('none');
    expect(f.ring()).not.toBeNull();
    f.ring()!.click();
    const tip = f.tooltip()!;
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toContain('Ventana de contexto');
    expect(tip.textContent).toContain('Ollama (Local)');
    expect(tip.textContent).toContain('Ejecución local');
  });

  it('renders 2.42 context breakdown and real provider limits in the popover and restores native on pagehide', async () => {
    const f = await fixture(composer242('OpenRouter: Free Models Router', true), `/c/${idA}`, defaultModels, {
      openrouter: {
        provider: 'openrouter',
        status: 200,
        rateLimited: false,
        limitRequests: 50,
        remainingRequests: 42,
        requestsUsed: 8,
        rateLimitHits: 0,
      },
    });
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    f.requests[0].resolve({
      conversationId: idA,
      source: 'measured',
      currentTokens: 25_600,
      maxTokens: 128_000,
      promptTokens: 20_000,
      cachedTokens: 4_000,
      outputTokens: 1_200,
      thinkingTokens: 400,
      limitSource: 'configured',
    });
    await settle();

    const nativeBtn = f.dom.window.document.getElementById('native-ctx')!;
    expect(nativeBtn.style.display).toBe('none');
    f.ring()!.click();
    const tip = f.tooltip()!;
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toContain('20% usado');
    expect(tip.textContent).toContain('25.6K de 128K tokens');
    expect(tip.textContent).toContain('Entrada y caché');
    expect(tip.textContent).toContain('Salida y razonamiento');
    expect(tip.textContent).toContain('Libre');
    expect(tip.textContent).toContain('OpenRouter');
    expect(tip.textContent).toContain('84% restante');

    f.dom.window.dispatchEvent(new f.dom.window.Event('pagehide'));
    expect(nativeBtn.style.display).toBe('');
    expect(f.ring()).toBeNull();
    expect(f.tooltip()).toBeNull();
  });

  it('discards stale conversation responses and requests the newly opened conversation', async () => {
    const f = await fixture(composer242('OpenCode: Big Pickle', true), `/c/${idA}`);
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    expect(f.requests[0].payload.conversationId).toBe(idA);

    f.dom.reconfigure({ url: `http://127.0.0.1/c/${idB}` });
    f.dom.window.dispatchEvent(new f.dom.window.Event('popstate'));
    f.requests[0].resolve({ conversationId: idA, source: 'measured', currentTokens: 90_000, maxTokens: 100_000 });
    await vi.waitFor(() => expect(f.requests).toHaveLength(2));
    expect(f.requests[1].payload.conversationId).toBe(idB);
    f.requests[1].resolve({ conversationId: idB, source: 'measured', currentTokens: 12_800, maxTokens: 128_000 });
    await settle();
    expect(f.ring()!.getAttribute('aria-label')).toContain('10 % usado');
  });

  it('restores the native indicator when switching from an external model back to a native model', async () => {
    const f = await fixture(composer242('OpenCode: Big Pickle', true), `/c/${idA}`);
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    const nativeBtn = f.dom.window.document.getElementById('native-ctx')!;
    expect(nativeBtn.style.display).toBe('none');
    expect(f.ring()).not.toBeNull();

    const trigger = f.dom.window.document.querySelector('[data-testid="model-selector-trigger"]')!;
    trigger.textContent = 'Gemini Neon Medio';
    f.dom.window.dispatchEvent(new f.dom.window.Event('focus'));
    await settle();
    expect(nativeBtn.style.display).toBe('');
    expect(f.ring()).toBeNull();
  });
});
