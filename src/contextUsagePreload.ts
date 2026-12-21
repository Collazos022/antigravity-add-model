/** Independent sandbox-safe preload for Antigravity 2.42+ context & usage indicator on external/local models. */
import { ipcRenderer } from 'electron';

window.addEventListener('DOMContentLoaded', () => {
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const composerSelector =
    '[data-testid="agent-input-box"], .no-focus-agent-input, ' +
    '[role="combobox"][contenteditable="true"][aria-label="Message input"], ' +
    '[role="combobox"][contenteditable="true"][aria-label="Entrada de mensaje"]';
  const triggerSelector =
    '[data-testid="model-selector-trigger"], button[aria-label*="Select model" i], ' +
    'button[aria-label*="Choose model" i], button[aria-label*="Switch model" i], ' +
    'button[aria-label*="Seleccionar modelo" i], button[aria-label*="Elegir modelo" i], ' +
    'button[aria-label*="Cambiar modelo" i]';

  type Usage = {
    conversationId: string;
    source: 'measured' | 'estimated' | 'unavailable';
    currentTokens?: number;
    maxTokens?: number;
    limitSource?: 'configured' | 'public-catalog';
    promptTokens?: number;
    cachedTokens?: number;
    outputTokens?: number;
    thinkingTokens?: number;
    measuredAt?: number;
  };
  type ConversationProps = {
    conversationId?: unknown;
    cascadeId?: unknown;
    activeConversationId?: unknown;
    currentConversationId?: unknown;
    conversation?: { id?: unknown };
    cascade?: { id?: unknown };
  };
  type ConversationFiber = { memoizedProps?: ConversationProps; return?: ConversationFiber };
  type Target = {
    trigger: HTMLElement;
    nativeIndicator?: HTMLElement;
    voiceButton?: HTMLElement;
    conversationId?: string;
    modelName: string;
    key: string;
  };
  type CustomModelMeta = {
    name?: string;
    displayName?: string;
    provider?: string;
    contextWindow?: number;
  };
  type ProviderLimit = {
    provider: string;
    status: number;
    rateLimited: boolean;
    limitRequests?: number;
    remainingRequests?: number;
    limitTokens?: number;
    remainingTokens?: number;
    resetAt?: number;
    requestsUsed: number;
    rateLimitHits: number;
  };
  type Tone = 'ok' | 'warn' | 'critical' | 'none';
  type State = {
    composer: HTMLElement;
    target: Target;
    ring: HTMLButtonElement;
    hiddenNative?: HTMLElement;
    inFlight: boolean;
    queued: boolean;
    discover: boolean;
    lastRequest: number;
    usage?: Usage;
  };

  const states = new Map<HTMLElement, State>();
  const style = document.createElement('style');
  style.textContent =
    '[data-agy-context-ring]{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.06);color:rgba(255,255,255,.9);cursor:pointer;transition:background .15s ease}' +
    '[data-agy-context-ring]:hover,[data-agy-context-ring]:focus-visible{background:rgba(255,255,255,.13);outline:none}' +
    '[data-agy-quota-tooltip]{position:fixed;z-index:2147483000;width:332px;max-width:calc(100vw - 24px);padding:14px;border:1px solid rgba(255,255,255,.1);border-radius:14px;background:rgba(22,22,24,.98);box-shadow:0 14px 40px rgba(0,0,0,.6);color:#e4e4e7;font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;text-align:left;user-select:none}' +
    '[data-agy-quota-tooltip][hidden]{display:none}' +
    '[data-agy-quota-tooltip] .agy-n242-kicker{font-size:12px;color:#a1a1aa;margin-bottom:8px}' +
    '[data-agy-quota-tooltip] .agy-n242-metrics{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:8px}' +
    '[data-agy-quota-tooltip] .agy-n242-pct{font-size:13px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums}' +
    '[data-agy-quota-tooltip] .agy-n242-tokens{font-size:12px;color:#a1a1aa;font-variant-numeric:tabular-nums}' +
    '[data-agy-quota-tooltip] .agy-n242-bar{display:flex;height:6px;width:100%;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden;margin-bottom:10px}' +
    '[data-agy-quota-tooltip] .agy-n242-seg-in{background:#d4d4d8;height:100%}' +
    '[data-agy-quota-tooltip] .agy-n242-seg-out{background:#71717a;height:100%}' +
    '[data-agy-quota-tooltip] .agy-n242-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:3px 0;font-size:12px;color:#e4e4e7}' +
    '[data-agy-quota-tooltip] .agy-n242-item-left{display:flex;align-items:center;gap:8px;min-width:0}' +
    '[data-agy-quota-tooltip] .agy-n242-dot{width:8px;height:8px;border-radius:50%;flex:none;box-sizing:border-box}' +
    '[data-agy-quota-tooltip] .agy-n242-dot-in{background:#d4d4d8}' +
    '[data-agy-quota-tooltip] .agy-n242-dot-out{background:#71717a}' +
    '[data-agy-quota-tooltip] .agy-n242-dot-free{border:1.5px solid #71717a;background:transparent}' +
    '[data-agy-quota-tooltip] .agy-n242-item-val{font-weight:600;color:#fff;font-variant-numeric:tabular-nums}' +
    '[data-agy-quota-tooltip] .agy-n242-divider{height:1px;background:rgba(255,255,255,.08);margin:12px -14px}' +
    '[data-agy-quota-tooltip] .agy-n242-prov{font-size:12px;font-weight:700;color:#fff;margin:8px 0 6px}' +
    '[data-agy-quota-tooltip] .agy-n242-usage-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:4px 0}' +
    '[data-agy-quota-tooltip] .agy-n242-usage-left{min-width:0;flex:1}' +
    '[data-agy-quota-tooltip] .agy-n242-usage-label{font-size:12px;color:#a1a1aa}' +
    '[data-agy-quota-tooltip] .agy-n242-usage-sub{font-size:11px;color:#71717a;margin-top:2px}' +
    '[data-agy-quota-tooltip] .agy-n242-usage-right{display:flex;align-items:center;gap:8px;flex:none;font-size:12px;color:#d4d4d8;font-variant-numeric:tabular-nums}' +
    '[data-agy-quota-tooltip] .agy-n242-ring{width:20px;height:20px;flex:none}';
  document.head.append(style);

  const limits = new Map<string, { maxTokens: number; limitSource: Usage['limitSource']; expires: number }>();
  let stopped = false;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let customNames: string[] = [];
  let customModels: CustomModelMeta[] = [];
  let namesAt = 0;
  let namesPending = false;
  let providerLimits: Record<string, ProviderLimit> = {};
  let limitsAt = 0;
  let limitsPending = false;
  let tooltip: HTMLDivElement | undefined;
  let tooltipOwner: HTMLElement | undefined;

  const make = (tag: string, className: string, content?: string): HTMLElement => {
    const created = document.createElement(tag);
    if (className) created.className = className;
    if (content !== undefined) created.textContent = content;
    return created;
  };

  function countdownText(resetAt?: number): string {
    if (!resetAt) return '';
    const diff = resetAt - Date.now();
    if (diff <= 0) return 'ahora';
    const minutes = Math.ceil(diff / 60_000);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const mins = minutes % 60;
    if (days > 0) return `${days} d ${hours} h`;
    if (hours > 0) return `${hours} h ${mins} min`;
    return `${mins} min`;
  }

  function resetText(resetAt?: number): string {
    if (!resetAt) return 'Sin hora de reseteo';
    const countdown = countdownText(resetAt);
    return countdown === 'ahora' ? 'Restablece ahora' : `Restablece en ${countdown}`;
  }

  function nativeRingSvg(fraction?: number): string {
    const filled = typeof fraction === 'number' ? Math.max(0, Math.min(1, fraction)) : 0;
    const r = 7.5;
    const c = 2 * Math.PI * r;
    const stroke = filled >= 0.9 ? '#ef4444' : filled >= 0.75 ? '#f59e0b' : 'currentColor';
    const arc =
      filled > 0
        ? `<circle cx="10" cy="10" r="${r}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - filled)).toFixed(2)}" transform="rotate(-90 10 10)"/>`
        : '';
    return `<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="${r}" fill="none" stroke="currentColor" stroke-width="2" opacity=".22"/>${arc}</svg>`;
  }

  function usageCircleSvg(percent: number | null, tone: Tone): string {
    const r = 7.2;
    const c = 2 * Math.PI * r;
    const stroke =
      tone === 'critical' ? '#ef4444' : tone === 'warn' ? '#f59e0b' : tone === 'ok' ? '#4ade80' : '#71717a';
    const arc =
      percent !== null
        ? `<circle cx="10" cy="10" r="${r}" fill="none" stroke="${stroke}" stroke-width="2.1" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - Math.max(0, Math.min(100, percent)) / 100)).toFixed(2)}" transform="rotate(-90 10 10)"/>`
        : '';
    return `<svg class="agy-n242-ring" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="${r}" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="2.1"/>${arc}</svg>`;
  }

  function formatCompactTokens(value: number): string {
    if (!Number.isFinite(value) || value < 0) return '0';
    if (value >= 1_000_000) {
      const m = value / 1_000_000;
      return `${m % 1 === 0 ? m.toFixed(0) : m.toFixed(1)}M`;
    }
    if (value >= 1_000) {
      const k = value / 1_000;
      return `${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}K`;
    }
    return String(Math.round(value));
  }

  function stripProviderLabel(label: string): string {
    return label
      .replace(/^(?:opencode|openrouter|ollama|google|nvidia|recursive|z\.ai|deepseek|meta|anthropic|openai)\s*:\s*/i, '')
      .replace(/\s*\((?:free|local|gratis)\)\s*$/i, '')
      .trim()
      .toLowerCase();
  }

  function findCustomModel(modelName: string): CustomModelMeta | undefined {
    const clean = modelName.trim().toLowerCase();
    const stripped = stripProviderLabel(modelName);
    if (!clean) return undefined;
    return customModels.find((m) => {
      const disp = (m.displayName || '').trim().toLowerCase();
      const dispStripped = stripProviderLabel(m.displayName || '');
      const name = (m.name || '').trim().toLowerCase();
      return (
        (disp && (clean === disp || clean.startsWith(`${disp} (`))) ||
        (dispStripped && stripped && (stripped === dispStripped || clean === dispStripped)) ||
        (name && (clean === name || clean.startsWith(`${name} (`)))
      );
    });
  }

  function isExternalModel(modelName: string): boolean {
    return Boolean(findCustomModel(modelName));
  }

  function refreshProviderLimits(): void {
    if (stopped || limitsPending || Date.now() - limitsAt < 30_000) return;
    limitsAt = Date.now();
    limitsPending = true;
    void ipcRenderer
      .invoke('storage:get-diagnostics')
      .then((diag: { providerLimits?: Record<string, ProviderLimit> } | null) => {
        if (diag?.providerLimits && typeof diag.providerLimits === 'object') {
          providerLimits = diag.providerLimits;
          for (const state of states.values()) {
            if (tooltipOwner === state.ring) renderTooltip(state);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        limitsPending = false;
      });
  }

  function restoreHiddenNative(state: State): void {
    if (state.hiddenNative) {
      if (state.hiddenNative.dataset.agyHiddenNative === '1') {
        state.hiddenNative.style.display = state.hiddenNative.dataset.agyPrevDisplay || '';
        delete state.hiddenNative.dataset.agyHiddenNative;
        delete state.hiddenNative.dataset.agyPrevDisplay;
      }
      state.hiddenNative = undefined;
    }
  }

  function ensureTooltip(): HTMLDivElement {
    if (tooltip) return tooltip;
    tooltip = document.createElement('div');
    tooltip.dataset.agyQuotaTooltip = '';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    document.body.append(tooltip);
    return tooltip;
  }

  function renderTooltip(state: State): void {
    if (!tooltip || tooltip.hidden) return;
    tooltip.replaceChildren();
    const usage = state.usage;
    const modelMeta = findCustomModel(state.target.modelName);
    const counted =
      (usage?.source === 'measured' || usage?.source === 'estimated') &&
      typeof usage.currentTokens === 'number' &&
      Number.isFinite(usage.currentTokens);
    const count = counted ? Math.max(0, usage!.currentTokens!) : 0;
    const limit =
      usage?.maxTokens && usage.maxTokens > 0
        ? usage.maxTokens
        : modelMeta?.contextWindow && modelMeta.contextWindow > 0
          ? modelMeta.contextWindow
          : 128_000;
    const fraction = counted && limit > 0 ? Math.max(0, Math.min(1, count / limit)) : 0;
    const pct = Math.round(fraction * 100);

    tooltip.append(make('div', 'agy-n242-kicker', 'Ventana de contexto'));

    const metrics = make('div', 'agy-n242-metrics');
    metrics.append(
      make('span', 'agy-n242-pct', counted ? `${pct}% usado` : 'Sin datos'),
      make(
        'span',
        'agy-n242-tokens',
        counted ? `${formatCompactTokens(count)} de ${formatCompactTokens(limit)} tokens` : `Límite ${formatCompactTokens(limit)}`,
      ),
    );
    tooltip.append(metrics);

    const promptAndCache =
      usage?.source === 'measured'
        ? Math.max(0, (usage.promptTokens || 0) + (usage.cachedTokens || 0))
        : 0;
    const outAndThink =
      usage?.source === 'measured'
        ? Math.max(0, (usage.outputTokens || 0) + (usage.thinkingTokens || 0))
        : 0;
    const primaryTokens = usage?.source === 'measured' && promptAndCache > 0 ? promptAndCache : count;
    const secondaryTokens = usage?.source === 'measured' ? outAndThink : 0;
    const freeTokens = Math.max(0, limit - Math.min(limit, count));

    const bar = make('div', 'agy-n242-bar');
    if (counted && limit > 0) {
      const segIn = make('div', 'agy-n242-seg-in');
      segIn.style.width = `${Math.min(100, (primaryTokens / limit) * 100).toFixed(2)}%`;
      const segOut = make('div', 'agy-n242-seg-out');
      segOut.style.width = `${Math.min(100, (secondaryTokens / limit) * 100).toFixed(2)}%`;
      bar.append(segIn, segOut);
    }
    tooltip.append(bar);

    const addBreakdownRow = (dotClass: string, label: string, valText: string) => {
      const row = make('div', 'agy-n242-item');
      const left = make('span', 'agy-n242-item-left');
      left.append(make('span', `agy-n242-dot ${dotClass}`), make('span', '', label));
      row.append(left, make('span', 'agy-n242-item-val', valText));
      tooltip!.append(row);
    };

    if (usage?.source === 'measured') {
      addBreakdownRow('agy-n242-dot-in', 'Entrada y caché', formatCompactTokens(primaryTokens));
      addBreakdownRow('agy-n242-dot-out', 'Salida y razonamiento', formatCompactTokens(secondaryTokens));
    } else {
      addBreakdownRow('agy-n242-dot-in', 'Conversación (estimado)', counted ? formatCompactTokens(count) : '—');
    }
    addBreakdownRow('agy-n242-dot-free', 'Libre', formatCompactTokens(freeTokens));

    tooltip.append(make('div', 'agy-n242-divider'));
    tooltip.append(make('div', 'agy-n242-kicker', 'Uso'));

    const providerKey = (modelMeta?.provider || 'external').toLowerCase();
    const localProviders = new Set(['ollama', 'lmstudio', 'llamacpp', 'vllm', 'localai', 'tabby', 'textgen', 'litellm', 'aphrodite']);
    const providerTitle =
      providerKey === 'opencode'
        ? 'OpenCode'
        : providerKey === 'openrouter'
          ? 'OpenRouter'
          : providerKey === 'ollama'
            ? 'Ollama (Local)'
            : providerKey === 'external'
              ? state.target.modelName || 'Modelo externo'
              : providerKey.charAt(0).toUpperCase() + providerKey.slice(1);
    tooltip.append(make('div', 'agy-n242-prov', providerTitle));

    const snap = providerLimits[providerKey];
    const row = make('div', 'agy-n242-usage-row');
    const left = make('div', 'agy-n242-usage-left');
    const right = make('div', 'agy-n242-usage-right');

    if (localProviders.has(providerKey)) {
      left.append(
        make('div', 'agy-n242-usage-label', 'Ejecución local (GPU/RAM)'),
        make(
          'div',
          'agy-n242-usage-sub',
          snap?.requestsUsed ? `${snap.requestsUsed} solicitudes en esta sesión` : 'Sin cuota externa',
        ),
      );
      right.append(make('span', '', 'Local'));
      right.insertAdjacentHTML('beforeend', usageCircleSvg(100, 'ok'));
    } else if (snap && snap.rateLimited) {
      const eta = snap.resetAt ? resetText(snap.resetAt) : 'Límite alcanzado (HTTP 429)';
      left.append(make('div', 'agy-n242-usage-label', 'Límite del proveedor'), make('div', 'agy-n242-usage-sub', eta));
      right.append(make('span', '', '0% restante'));
      right.insertAdjacentHTML('beforeend', usageCircleSvg(0, 'critical'));
    } else if (snap && snap.limitRequests && snap.remainingRequests !== undefined) {
      const remPct = Math.round((snap.remainingRequests / snap.limitRequests) * 100);
      const tone: Tone = remPct <= 10 ? 'critical' : remPct <= 25 ? 'warn' : 'ok';
      const sub = snap.resetAt ? resetText(snap.resetAt) : `${snap.remainingRequests}/${snap.limitRequests} solicitudes`;
      left.append(make('div', 'agy-n242-usage-label', 'Límite de solicitudes'), make('div', 'agy-n242-usage-sub', sub));
      right.append(make('span', '', `${remPct}% restante`));
      right.insertAdjacentHTML('beforeend', usageCircleSvg(remPct, tone));
    } else if (snap && snap.limitTokens && snap.remainingTokens !== undefined) {
      const remPct = Math.round((snap.remainingTokens / snap.limitTokens) * 100);
      const tone: Tone = remPct <= 10 ? 'critical' : remPct <= 25 ? 'warn' : 'ok';
      const sub = snap.resetAt ? resetText(snap.resetAt) : 'Reportado por el proveedor';
      left.append(make('div', 'agy-n242-usage-label', 'Límite de tokens'), make('div', 'agy-n242-usage-sub', sub));
      right.append(make('span', '', `${remPct}% restante`));
      right.insertAdjacentHTML('beforeend', usageCircleSvg(remPct, tone));
    } else {
      const reqs = snap?.requestsUsed || 0;
      const sub = snap?.rateLimitHits
        ? `${snap.rateLimitHits} bloqueos 429 · ${reqs} reqs`
        : reqs > 0
          ? `${reqs} reqs en sesión · sin cabecera de cuota`
          : 'No consume cuota Gemini · medido al consultar';
      left.append(make('div', 'agy-n242-usage-label', 'Límite del proveedor'), make('div', 'agy-n242-usage-sub', sub));
      right.append(make('span', '', '—'));
      right.insertAdjacentHTML('beforeend', usageCircleSvg(null, 'none'));
    }

    row.append(left, right);
    tooltip.append(row);
  }

  function positionTooltip(): void {
    if (!tooltip || !tooltipOwner) return;
    const rect = tooltipOwner.getBoundingClientRect();
    const width = tooltip.offsetWidth || 332;
    const height = tooltip.offsetHeight || 0;
    const margin = 8;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
    let top = rect.top - height - margin;
    if (top < margin) top = rect.bottom + margin;
    if (top + height > window.innerHeight - margin) top = Math.max(margin, window.innerHeight - height - margin);
    tooltip.style.left = `${Math.round(left)}px`;
    tooltip.style.top = `${Math.round(top)}px`;
  }

  function showTooltip(state: State, owner: HTMLElement): void {
    if (stopped) return;
    tooltipOwner = owner;
    const element = ensureTooltip();
    element.hidden = false;
    renderTooltip(state);
    positionTooltip();
  }

  function hideTooltip(): void {
    tooltipOwner = undefined;
    if (!tooltip) return;
    tooltip.hidden = true;
    tooltip.replaceChildren();
  }

  const visible = (element: HTMLElement) => {
    for (let current: HTMLElement | null = element; current; current = current.parentElement) {
      if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
      const computed = window.getComputedStyle(current);
      if (computed.display === 'none' || computed.visibility === 'hidden') return false;
    }
    return true;
  };
  const text = (element: HTMLElement) =>
    (element.textContent || '').replace(/[▾▲▼◂▸◀▶]/g, '').replace(/\s+/g, ' ').trim();
  const idFrom = (value: unknown): string | undefined =>
    typeof value === 'string' && uuid.test(value) ? value : undefined;

  const composers = () => {
    const editorSelector = 'textarea, [role="combobox"][contenteditable="true"]';
    const candidates = Array.from(document.querySelectorAll<HTMLElement>(composerSelector)).filter(
      (candidate) => visible(candidate) && (candidate.matches(editorSelector) || candidate.querySelector(editorSelector)),
    );
    return candidates
      .filter((candidate) => !candidates.some((other) => other !== candidate && candidate.contains(other)))
      .sort((a, b) => Number(b.matches(editorSelector)) - Number(a.matches(editorSelector)));
  };

  function conversationIdentity(element: HTMLElement): string | undefined {
    for (const attr of ['data-conversation-id', 'data-cascade-id']) {
      const id = idFrom(element.getAttribute(attr));
      if (id) return id;
    }
    try {
      const key = Object.keys(element).find(
        (name) => name.startsWith('__reactFiber') || name.startsWith('__reactInternalInstance'),
      );
      let fiber = key ? (element as unknown as Record<string, ConversationFiber>)[key] : undefined;
      for (let depth = 0; fiber && depth < 80; depth++, fiber = fiber.return) {
        const props = fiber.memoizedProps;
        if (!props || typeof props !== 'object') continue;
        for (const value of [
          props.conversationId,
          props.cascadeId,
          props.activeConversationId,
          props.currentConversationId,
          props.conversation?.id,
          props.cascade?.id,
        ]) {
          const id = idFrom(value);
          if (id) return id;
        }
      }
    } catch {
      /* Layout React desconocido: dejar sin identidad. */
    }
    return undefined;
  }

  function isComposerActionButton(node: HTMLElement): boolean {
    const testId = (node.getAttribute('data-testid') || '').toLowerCase();
    const label = (node.getAttribute('aria-label') || '').toLowerCase();
    const title = (node.getAttribute('title') || '').toLowerCase();
    const txt = text(node).toLowerCase();
    if (txt === '+' || txt === '＋') return true;
    const meta = `${testId} ${label} ${title}`;
    if (
      /\b(add|attach|agregar|añadir|adjuntar|plus|mention|mencionar|upload|file|archivo|image|imagen|voice|voz|mic|microphone|micrófono|dictat\w*|dictar|record|grabar|audio|speech|hablar|send|enviar|submit|stop|detener|cancel|cancelar|permission|permiso|turbo|review|plan|model[-_]?selector)\b/i.test(
        meta,
      )
    )
      return true;
    return node.getAttribute('type') === 'submit';
  }

  function findVoiceButton(scope: HTMLElement, trigger: HTMLElement): HTMLElement | undefined {
    const candidates = Array.from(scope.querySelectorAll<HTMLElement>('button, [role="button"]')).filter((node) => {
      if (
        node === trigger ||
        node.hasAttribute('data-agy-context-ring') ||
        node.closest('[data-agy-quota-tooltip]') ||
        !visible(node)
      )
        return false;
      return true;
    });
    const byMeta = candidates.find((node) => {
      const meta = `${node.getAttribute('data-testid') || ''} ${node.getAttribute('aria-label') || ''} ${node.getAttribute('title') || ''}`;
      return /\b(voice|voz|mic|microphone|micrófono|dictat\w*|dictar|record|grabar|audio|speech|hablar)\b/i.test(meta);
    });
    if (byMeta) return byMeta;
    const permBtn = candidates.find((node) =>
      /\b(turbo|permission|permiso|review)\b/i.test(`${node.getAttribute('aria-label') || ''} ${text(node)}`),
    );
    if (permBtn?.parentElement) {
      const rightSiblings = Array.from(permBtn.parentElement.querySelectorAll<HTMLElement>('button, [role="button"]')).filter(
        (el) => {
          if (
            el === permBtn ||
            el === trigger ||
            !visible(el) ||
            el.hasAttribute('data-agy-context-ring') ||
            !Boolean(permBtn.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
          )
            return false;
          const m = `${el.getAttribute('data-testid') || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`;
          if (/(?:context|contexto|quota|cuota|usage|uso)/i.test(m)) return false;
          if (el.querySelector('svg circle')) return false;
          return true;
        },
      );
      if (rightSiblings.length >= 2) return rightSiblings[0];
    }
    return undefined;
  }

  function findNativeContextIndicator(
    scope: HTMLElement,
    trigger: HTMLElement,
    voiceButton?: HTMLElement,
  ): HTMLElement | undefined {
    const candidates = Array.from(scope.querySelectorAll<HTMLElement>('button, [role="button"]')).filter((node) => {
      if (
        node === trigger ||
        node === voiceButton ||
        node.hasAttribute('data-agy-context-ring') ||
        node.closest('[data-agy-quota-tooltip]')
      )
        return false;
      if (node.dataset.agyHiddenNative === '1') return !isComposerActionButton(node);
      if (!visible(node)) return false;
      return !isComposerActionButton(node);
    });
    const byAttr = candidates.find((node) => {
      const testId = (node.getAttribute('data-testid') || '').toLowerCase();
      const label = (node.getAttribute('aria-label') || '').toLowerCase();
      const title = (node.getAttribute('title') || '').toLowerCase();
      if (
        /(?:context[-_]?(?:window|usage|meter|indicator|ring)|quota[-_]?(?:indicator|ring|meter)|token[-_]?usage)/i.test(
          testId,
        )
      )
        return true;
      if (
        /(?:context\s*window|ventana\s*de\s*contexto|context\s*(?:and|y)\s*quota|indicador\s*de\s*contexto|token\s*usage|uso\s*de\s*contexto)/i.test(
          `${label} ${title}`,
        )
      )
        return true;
      return false;
    });
    if (byAttr) return byAttr;
    const structural = candidates.filter((node) => {
      if (text(node).length > 4) return false;
      const svg = node.querySelector('svg');
      if (!svg || !svg.querySelector('circle')) return false;
      const parent = node.parentElement;
      if (!parent) return false;
      const siblings = Array.from(parent.children).filter(
        (el) => el !== node && !el.hasAttribute('data-agy-context-ring'),
      );
      return siblings.some((sib) => {
        const sibLabel = (sib.getAttribute('aria-label') || '').toLowerCase();
        const sibText = (sib.textContent || '').trim().toLowerCase();
        return (
          /send|enviar|voice|voz|mic|microphone|micrófono|grabar|audio|permission|permiso|turbo|review|plan/.test(
            `${sibLabel} ${sibText}`,
          ) || sib.getAttribute('type') === 'submit'
        );
      });
    });
    if (voiceButton && structural.length > 0) {
      const afterVoice = structural.find((node) =>
        Boolean(voiceButton.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING),
      );
      if (afterVoice) return afterVoice;
    }
    return structural[0];
  }

  function readTarget(composer: HTMLElement): Target | undefined {
    if (!composer.isConnected || !visible(composer)) return undefined;
    let scope = composer;
    let trigger = scope.querySelector<HTMLElement>(triggerSelector);
    if (composer.matches('[data-lexical-editor], [contenteditable="true"]')) {
      for (
        let depth = 0;
        !trigger && depth < 6 && scope.parentElement && scope.parentElement !== document.body;
        depth++
      ) {
        scope = scope.parentElement;
        const controls = Array.from(scope.querySelectorAll<HTMLElement>(triggerSelector)).filter(visible);
        if (controls.length > 1) break;
        if (controls.length === 1) trigger = controls[0];
      }
    }
    if (!trigger) {
      trigger = Array.from(scope.querySelectorAll<HTMLElement>('button, [role="button"]')).find((button) => {
        if (button.hasAttribute('data-agy-context-ring') || !visible(button)) return false;
        const name = text(button);
        if (!name || name.length > 120 || /attach|add context|agregar contexto|mention|send|submit/i.test(button.getAttribute('aria-label') || ''))
          return false;
        return (
          customNames.includes(name.toLowerCase()) ||
          customNames.includes(stripProviderLabel(name)) ||
          (/\b(gemini|claude|sonnet|opus|haiku|gpt|deepseek|qwen|llama|mistral|gemma|nemotron|flint)\b/i.test(name) &&
            !!button.querySelector('svg, .codicon-chevron-down'))
        );
      });
    }
    if (!trigger || !visible(trigger)) return undefined;
    const modelName = text(trigger);
    if (!modelName) return undefined;
    const voiceButton = findVoiceButton(scope, trigger);
    const nativeIndicator = findNativeContextIndicator(scope, trigger, voiceButton);
    let conversationId = conversationIdentity(composer) || conversationIdentity(trigger);
    const panel = composer.closest<HTMLElement>(
      '[data-testid="conversation-view"], [data-testid="cascade-view"], [data-conversation-id], [data-cascade-id]',
    );
    if (!conversationId && panel) conversationId = conversationIdentity(panel);
    if (!conversationId && composers().length === 1) {
      const route = `${window.location.pathname} ${window.location.hash}`;
      conversationId = idFrom(route.match(/(?:\/c\/|\/conversation\/)([a-f0-9-]{36})(?:[/?#\s]|$)/i)?.[1]);
    }
    return { trigger, nativeIndicator, voiceButton, modelName, conversationId, key: `${conversationId || ''}\n${modelName}` };
  }

  function render(state: State): void {
    const { usage, target, ring } = state;
    const { nativeIndicator, voiceButton } = target;
    const external = isExternalModel(target.modelName);

    // Modelos nativos de Antigravity 2.42+: siempre intactos, nunca inyectamos elementos propios.
    if (!external) {
      restoreHiddenNative(state);
      delete ring.dataset.nativeSlot;
      if (tooltipOwner === ring) hideTooltip();
      ring.remove();
      return;
    }

    const anchor = voiceButton || nativeIndicator;
    if (!anchor) {
      restoreHiddenNative(state);
      if (tooltipOwner === ring) hideTooltip();
      ring.remove();
      return;
    }

    const measured =
      usage?.source === 'measured' && typeof usage.currentTokens === 'number' && Number.isFinite(usage.currentTokens);
    const estimated =
      usage?.source === 'estimated' && typeof usage.currentTokens === 'number' && Number.isFinite(usage.currentTokens);
    const counted = measured || estimated;
    const count = counted ? usage!.currentTokens! : undefined;
    const modelMeta = findCustomModel(target.modelName);
    const limit =
      count === undefined
        ? undefined
        : usage?.maxTokens && usage.maxTokens > 0
          ? usage.maxTokens
          : modelMeta?.contextWindow && modelMeta.contextWindow > 0
            ? modelMeta.contextWindow
            : 128_000;
    const fraction = count !== undefined && limit ? Math.max(0, Math.min(1, count / limit)) : undefined;

    const description =
      fraction !== undefined
        ? `Ventana de contexto: ${Math.round(fraction * 100)} % usado (${count!.toLocaleString('en-US')} de ${limit!.toLocaleString('en-US')} tokens)`
        : 'Ventana de contexto y uso del modelo externo';
    if (ring.title) ring.removeAttribute('title');
    if (ring.getAttribute('aria-label') !== description) ring.setAttribute('aria-label', description);

    if (nativeIndicator) {
      if (state.hiddenNative && state.hiddenNative !== nativeIndicator) restoreHiddenNative(state);
      if (nativeIndicator.dataset.agyHiddenNative !== '1') {
        nativeIndicator.dataset.agyPrevDisplay = nativeIndicator.style.display || '';
        nativeIndicator.dataset.agyHiddenNative = '1';
        nativeIndicator.style.display = 'none';
      }
      state.hiddenNative = nativeIndicator;
    } else {
      restoreHiddenNative(state);
    }

    ring.dataset.nativeSlot = 'true';
    const svg = nativeRingSvg(fraction);
    if (ring.innerHTML !== svg) ring.innerHTML = svg;
    if (anchor.nextElementSibling !== ring) anchor.insertAdjacentElement('afterend', ring);
    refreshProviderLimits();
    if (tooltipOwner === ring) renderTooltip(state);
  }

  async function request(state: State, force = false): Promise<void> {
    if (stopped || states.get(state.composer) !== state) return;
    if (!isExternalModel(state.target.modelName)) return;
    if (state.inFlight) {
      if (force) state.queued = true;
      return;
    }
    if (!force && Date.now() - state.lastRequest < 3000) return;
    const requested = state.target;
    const discoverLimit = state.discover;
    state.discover = false;
    state.inFlight = true;
    state.lastRequest = Date.now();
    try {
      const usage: Usage = await ipcRenderer.invoke('storage:get-chat-context-usage', {
        conversationId: requested.conversationId,
        modelName: requested.modelName,
        discoverLimit,
      });
      const current = readTarget(state.composer);
      if (stopped || !current || states.get(state.composer) !== state) return;
      if (current.key !== requested.key) {
        state.target = current;
        state.usage = undefined;
        state.lastRequest = 0;
        state.queued = true;
        render(state);
        return;
      }
      if (usage.conversationId && usage.conversationId !== requested.conversationId) return;
      state.target = current;
      if (typeof usage.maxTokens === 'number' && Number.isSafeInteger(usage.maxTokens) && usage.maxTokens > 0) {
        if (usage.limitSource === 'public-catalog')
          limits.set(requested.modelName, {
            maxTokens: usage.maxTokens,
            limitSource: usage.limitSource,
            expires: Date.now() + 300_000,
          });
      } else {
        const cached = limits.get(requested.modelName);
        if (cached && Date.now() < cached.expires)
          Object.assign(usage, { maxTokens: cached.maxTokens, limitSource: cached.limitSource });
      }
      state.usage = usage;
      render(state);
    } catch {
      const current = readTarget(state.composer);
      if (states.get(state.composer) === state && current && current.key === requested.key) {
        state.usage = undefined;
        render(state);
      }
    } finally {
      state.inFlight = false;
      if (state.queued && !stopped && states.get(state.composer) === state) {
        state.queued = false;
        void request(state, true);
      }
    }
  }

  function refresh(force = false): void {
    if (stopped) return;
    if (!namesPending && Date.now() - namesAt > 30_000) {
      namesAt = Date.now();
      namesPending = true;
      void ipcRenderer
        .invoke('storage:get-custom-models')
        .then((models: CustomModelMeta[]) => {
          customModels = Array.isArray(models) ? models : [];
          customNames = customModels
            .flatMap((model) => [model.displayName, stripProviderLabel(model.displayName || ''), model.name])
            .filter((name): name is string => typeof name === 'string' && name.length > 0)
            .map((name) => name.toLowerCase());
          refresh(true);
        })
        .catch(() => {})
        .finally(() => {
          namesPending = false;
        });
    }

    const targets = new Map<HTMLElement, Target>();
    const triggers = new Set<HTMLElement>();
    for (const composer of composers()) {
      const target = readTarget(composer);
      if (target && !triggers.has(target.trigger)) {
        targets.set(composer, target);
        triggers.add(target.trigger);
      }
    }
    for (const [composer, state] of states) {
      if (!targets.has(composer)) {
        if (tooltipOwner === state.ring) hideTooltip();
        restoreHiddenNative(state);
        state.ring.remove();
        states.delete(composer);
      }
    }
    for (const [composer, target] of targets) {
      let state = states.get(composer);
      let changed = false;
      if (!state) {
        const ring = document.createElement('button');
        ring.type = 'button';
        ring.dataset.agyContextRing = '';
        ring.className = 'agy-context-usage';
        state = { composer, target, ring, inFlight: false, queued: false, discover: false, lastRequest: 0 };
        const ownState = state;
        ring.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (tooltipOwner === ring) hideTooltip();
          else {
            refreshProviderLimits();
            showTooltip(ownState, ring);
          }
          ownState.discover = !ownState.usage?.maxTokens;
          void request(ownState, true);
        });
        ring.addEventListener('mousedown', (event) => event.stopPropagation());
        ring.addEventListener('mouseenter', () => {
          refreshProviderLimits();
          showTooltip(ownState, ring);
        });
        ring.addEventListener('mouseleave', hideTooltip);
        ring.addEventListener('focus', () => showTooltip(ownState, ring));
        ring.addEventListener('blur', hideTooltip);
        states.set(composer, state);
        changed = true;
      } else if (state.target.key !== target.key) {
        state.usage = undefined;
        state.lastRequest = 0;
        changed = true;
      }
      state.target = target;
      render(state);
      void request(state, force || changed);
    }
  }

  function schedule(): void {
    if (stopped || debounce) return;
    debounce = setTimeout(() => {
      debounce = undefined;
      refresh();
    }, 100);
  }

  const observer = new MutationObserver((records) => {
    if (
      records.some(
        (record) =>
          !(record.target instanceof Element && record.target.closest('[data-agy-context-ring], [data-agy-quota-tooltip]')),
      )
    )
      schedule();
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class', 'hidden', 'aria-hidden', 'data-conversation-id', 'data-cascade-id'],
  });

  const focus = () => refresh(true);
  const route = () => refresh(true);
  const reposition = () => {
    if (tooltipOwner) positionTooltip();
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') hideTooltip();
  };
  window.addEventListener('focus', focus);
  window.addEventListener('popstate', route);
  window.addEventListener('hashchange', route);
  window.addEventListener('scroll', reposition, true);
  window.addEventListener('resize', reposition);
  window.addEventListener('keydown', escape);
  const poll = setInterval(() => refresh(), 5000);

  window.addEventListener(
    'pagehide',
    () => {
      stopped = true;
      observer.disconnect();
      if (debounce) clearTimeout(debounce);
      clearInterval(poll);
      window.removeEventListener('focus', focus);
      window.removeEventListener('popstate', route);
      window.removeEventListener('hashchange', route);
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('keydown', escape);
      hideTooltip();
      tooltip?.remove();
      tooltip = undefined;
      for (const state of states.values()) {
        restoreHiddenNative(state);
        state.ring.remove();
      }
      states.clear();
      style.remove();
    },
    { once: true },
  );
  refresh();
});
