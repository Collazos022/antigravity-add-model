/** Independent sandbox-safe preload; deployment appends this module beside the settings preload. */
import { ipcRenderer } from 'electron';

window.addEventListener('DOMContentLoaded', () => {
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const composerSelector = '[data-testid="agent-input-box"], .no-focus-agent-input, ' +
    '[role="combobox"][contenteditable="true"][aria-label="Message input"], ' +
    '[role="combobox"][contenteditable="true"][aria-label="Entrada de mensaje"]';
  const triggerSelector = '[data-testid="model-selector-trigger"], button[aria-label*="Select model" i], ' +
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
    conversationId?: unknown; cascadeId?: unknown; activeConversationId?: unknown; currentConversationId?: unknown;
    conversation?: { id?: unknown }; cascade?: { id?: unknown };
  };
  type ConversationFiber = { memoizedProps?: ConversationProps; return?: ConversationFiber };
  type Target = {
    trigger: HTMLElement;
    nativeIndicator?: HTMLElement;
    voiceButton?: HTMLElement;
    modern242: boolean;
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
  type QuotaWindow = { remaining?: number; resetAt?: number };
  type QuotaAccount = {
    id: string;
    label?: string;
    fiveHour?: QuotaWindow;
    weekly?: QuotaWindow;
    stale: boolean;
    status: string;
  };
  type QuotaIndicator =
    | { kind: 'native'; fiveHour?: QuotaWindow; weekly?: QuotaWindow; measuredAt?: number }
    | {
        kind: 'pool';
        accounts: QuotaAccount[];
        fiveHour?: QuotaWindow;
        weekly?: QuotaWindow;
        measuredAt?: number;
      }
    | { kind: 'external'; fiveHour?: QuotaWindow; weekly?: QuotaWindow; measuredAt?: number }
    | { kind: 'unavailable'; reason: string };
  type Tone = 'ok' | 'warn' | 'critical' | 'none';
  type QuotaWindowId = 'fiveHour' | 'weekly';
  type State = {
    composer: HTMLElement;
    target: Target;
    ring: HTMLButtonElement;
    five: HTMLButtonElement;
    weekly: HTMLButtonElement;
    hiddenNative?: HTMLElement;
    inFlight: boolean;
    queued: boolean;
    discover: boolean;
    lastRequest: number;
    usage?: Usage;
    quota?: QuotaIndicator;
    quotaKey?: string;
    quotaAt?: number;
  };
  const states = new Map<HTMLElement, State>();
  const toolbarParents = new Set<HTMLElement>();
  const style = document.createElement('style');
  style.textContent =
    '[data-agy-context-toolbar]:has(> [data-agy-context-ring]){display:inline-flex!important;align-items:center;gap:4px;max-width:100%}' +
    '[data-agy-context-toolbar]>[data-testid="model-selector-trigger"]{min-width:0;flex:0 1 auto}' +
    '[data-agy-context-ring]{border-radius:50%;transition:background .15s ease}' +
    '[data-agy-context-ring]:hover,[data-agy-context-ring]:focus-visible{background:rgba(255,255,255,.1);outline:none}' +
    '[data-agy-context-ring][data-native-slot="true"]{width:28px!important;height:28px!important;cursor:pointer!important;background:rgba(255,255,255,.06);color:rgba(255,255,255,.9)}' +
    '[data-agy-context-ring][data-native-slot="true"]:hover,[data-agy-context-ring][data-native-slot="true"]:focus-visible{background:rgba(255,255,255,.13)}' +
    '[data-agy-quota-ring]{display:inline-flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;padding:0;border:0;border-radius:50%;background:transparent;color:rgba(255,255,255,.85);cursor:help;transition:background .15s ease,color .15s ease,opacity .15s ease}' +
    '[data-agy-quota-ring]:hover,[data-agy-quota-ring]:focus-visible{background:rgba(255,255,255,.1);outline:none}' +
    '[data-agy-quota-ring][data-state="external"],[data-agy-quota-ring][data-state="unavailable"]{opacity:.45}' +
    '[data-agy-quota-tooltip]{position:fixed;z-index:2147483000;width:332px;max-width:calc(100vw - 24px);padding:14px;border:1px solid rgba(255,255,255,.1);border-radius:14px;background:rgba(22,22,24,.98);box-shadow:0 14px 40px rgba(0,0,0,.6);color:#e4e4e7;font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;text-align:left;user-select:none}' +
    '[data-agy-quota-tooltip][hidden]{display:none}' +
    '[data-agy-quota-tooltip] .agy-quota-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}' +
    '[data-agy-quota-tooltip] .agy-quota-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;font-weight:700;color:#fff}' +
    '[data-agy-quota-tooltip] .agy-quota-tag{padding:2px 6px;border-radius:5px;background:#3f3f46;color:#d4d4d8;font-size:10px;font-weight:600}' +
    '[data-agy-quota-tooltip] .agy-quota-note{margin:0 0 8px;color:#a1a1aa;font-size:11px}' +
    '[data-agy-quota-tooltip] .agy-quota-section{margin:0 0 10px}' +
    '[data-agy-quota-tooltip] .agy-quota-section-title{margin-bottom:3px;color:#a1a1aa;font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}' +
    '[data-agy-quota-tooltip] .agy-quota-value{color:#fff;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}' +
    '[data-agy-quota-tooltip] .agy-quota-detail{color:#a1a1aa;font-size:10px}' +
    '[data-agy-quota-tooltip] .agy-quota-row{margin:0 0 8px}' +
    '[data-agy-quota-tooltip] .agy-quota-row[data-disabled="true"]{opacity:.45}' +
    '[data-agy-quota-tooltip] .agy-quota-row[data-disabled="true"] .agy-quota-track{background:#27272a}' +
    '[data-agy-quota-tooltip] .agy-quota-row-head{display:flex;justify-content:space-between;gap:8px;font-size:11px;color:#d4d4d8}' +
    '[data-agy-quota-tooltip] .agy-quota-row-head b{color:#fff;font-weight:600;font-variant-numeric:tabular-nums}' +
    '[data-agy-quota-tooltip] .agy-quota-track{height:6px;margin:4px 0 3px;border-radius:999px;background:#3f3f46;overflow:hidden}' +
    '[data-agy-quota-tooltip] .agy-quota-fill{height:100%;border-radius:999px;background:#10b981}' +
    '[data-agy-quota-tooltip] .agy-quota-fill[data-tone="warn"]{background:#f59e0b}' +
    '[data-agy-quota-tooltip] .agy-quota-fill[data-tone="critical"]{background:#ef4444}' +
    '[data-agy-quota-tooltip] .agy-quota-fill[data-tone="none"]{background:#71717a}' +
    '[data-agy-quota-tooltip] .agy-quota-reset{font-size:10px;color:#a1a1aa}' +
    '[data-agy-quota-tooltip] .agy-quota-account{margin:8px 0 0;padding-top:8px;border-top:1px solid rgba(255,255,255,.08)}' +
    '[data-agy-quota-tooltip] .agy-quota-account-head{display:flex;justify-content:space-between;gap:8px;font-size:11px;font-weight:600;color:#e4e4e7;margin-bottom:4px}' +
    '[data-agy-quota-tooltip] .agy-quota-account-state{font-weight:400;color:#a1a1aa}' +
    '[data-agy-quota-tooltip] .agy-quota-account-row{display:flex;justify-content:space-between;gap:8px;font-size:10px;color:#a1a1aa}' +
    '[data-agy-quota-tooltip] .agy-quota-footer{margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,.08);font-size:10px;color:#a1a1aa}' +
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
  const quotaCache = new Map<string, { at: number; data: QuotaIndicator }>();
  const quotaPending = new Map<string, Promise<QuotaIndicator>>();
  let tooltip: HTMLDivElement | undefined;
  let tooltipOwner: HTMLElement | undefined;
  const make = (tag: string, className: string, content?: string): HTMLElement => {
    const created = document.createElement(tag);
    if (className) created.className = className;
    if (content !== undefined) created.textContent = content;
    return created;
  };
  function quotaTtl(data: QuotaIndicator): number {
    return data.kind === 'unavailable' ? 15_000 : 45_000;
  }
  function quotaWindow(value: unknown): QuotaWindow | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const source = value as { remaining?: unknown; resetAt?: unknown };
    const remaining =
      typeof source.remaining === 'number' && Number.isFinite(source.remaining) && source.remaining >= 0 &&
      source.remaining <= 1
        ? source.remaining
        : undefined;
    const resetAt =
      typeof source.resetAt === 'number' && Number.isFinite(source.resetAt) && source.resetAt > 0
        ? source.resetAt
        : undefined;
    return remaining === undefined && resetAt === undefined ? undefined : { remaining, resetAt };
  }
  function sanitizeQuota(value: unknown): QuotaIndicator {
    if (!value || typeof value !== 'object') return { kind: 'unavailable', reason: 'ipc' };
    const source = value as Record<string, unknown>;
    if (source.kind === 'unavailable') {
      return { kind: 'unavailable', reason: typeof source.reason === 'string' ? source.reason : 'ipc' };
    }
    if (source.kind !== 'native' && source.kind !== 'external' && source.kind !== 'pool') {
      return { kind: 'unavailable', reason: 'ipc' };
    }
    const base = {
      fiveHour: quotaWindow(source.fiveHour),
      weekly: quotaWindow(source.weekly),
      measuredAt:
        typeof source.measuredAt === 'number' && Number.isFinite(source.measuredAt) ? source.measuredAt : undefined,
    };
    if (source.kind === 'pool') {
      const accounts = Array.isArray(source.accounts) ? source.accounts.slice(0, 20) : [];
      return {
        kind: 'pool',
        ...base,
        accounts: accounts.flatMap((entry, index) => {
          if (!entry || typeof entry !== 'object') return [];
          const account = entry as Record<string, unknown>;
          return [
            {
              id: typeof account.id === 'string' ? account.id : `account-${index}`,
              label: typeof account.label === 'string' ? account.label : undefined,
              fiveHour: quotaWindow(account.fiveHour),
              weekly: quotaWindow(account.weekly),
              stale: account.stale === true,
              status: typeof account.status === 'string' ? account.status : 'no-measurement',
            },
          ];
        }),
      };
    }
    return { kind: source.kind, ...base };
  }
  function percentText(value?: QuotaWindow): string {
    return value && typeof value.remaining === 'number' ? `${Math.round(value.remaining * 100)} %` : '—';
  }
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
  function resetText(value?: QuotaWindow): string {
    if (!value) return 'Sin datos';
    if (!value.resetAt) return 'Sin hora de reseteo';
    const countdown = countdownText(value.resetAt);
    return countdown === 'ahora' ? 'Restablece ahora' : `Restablece en ${countdown}`;
  }
  function toneFor(value?: QuotaWindow): Tone {
    if (!value || typeof value.remaining !== 'number') return 'none';
    if (value.remaining < 0.1) return 'critical';
    if (value.remaining < 0.3) return 'warn';
    return 'ok';
  }
  function reasonText(reason: string): string {
    switch (reason) {
      case 'no-client':
        return 'No se encontró el cliente de cuotas de Antigravity.';
      case 'timeout':
        return 'La consulta de cuota tardó demasiado.';
      case 'no-session':
        return 'Inicia sesión en Antigravity para consultar la cuota.';
      case 'no-accounts':
        return 'No hay cuentas de Google configuradas para este modelo.';
      case 'no-measurement':
        return 'Sin medición reciente. Abre el panel de modelos y actualiza las cuotas.';
      case 'ipc':
        return 'No se pudo comunicar con el proceso principal.';
      case 'error':
        return 'No se pudo leer la cuota.';
      default:
        return 'No se pudo consultar la cuota.';
    }
  }
  function statusText(status: string): string {
    const labels: Record<string, string> = {
      ready: 'Lista',
      cooldown: 'En espera',
      'quota-exhausted': 'Cuota agotada',
      unauthorized: 'Sin autorización',
      forbidden: 'Sin acceso',
      'no-measurement': 'Sin medición',
    };
    return labels[status] || status;
  }
  function measuredText(at?: number): string {
    if (!at) return '';
    const minutes = Math.floor(Math.max(0, Date.now() - at) / 60_000);
    if (minutes < 1) return 'Actualizado hace menos de 1 min';
    if (minutes < 60) return `Actualizado hace ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `Actualizado hace ${hours} h`;
    return `Actualizado hace ${Math.floor(hours / 24)} d`;
  }
  function requestQuota(modelName: string, force = false): Promise<QuotaIndicator> {
    const key = modelName.trim().toLowerCase();
    const cached = quotaCache.get(key);
    if (!force && cached && Date.now() - cached.at < quotaTtl(cached.data)) return Promise.resolve(cached.data);
    const running = quotaPending.get(key);
    if (running) return running;
    const run = Promise.resolve()
      .then(() => ipcRenderer.invoke('storage:get-quota-indicator', { modelName }))
      .then((value: unknown) => sanitizeQuota(value))
      .catch((): QuotaIndicator => ({ kind: 'unavailable', reason: 'ipc' }))
      .then((data) => {
        quotaCache.set(key, { at: Date.now(), data });
        if (quotaCache.size > 30) quotaCache.delete(quotaCache.keys().next().value!);
        return data;
      })
      .finally(() => quotaPending.delete(key));
    quotaPending.set(key, run);
    return run;
  }
  async function loadQuota(state: State, force = false): Promise<void> {
    if (stopped || states.get(state.composer) !== state) return;
    const key = state.target.key;
    const modelName = state.target.modelName;
    if (
      !force &&
      state.quota &&
      state.quotaKey === key &&
      Date.now() - (state.quotaAt || 0) < quotaTtl(state.quota)
    )
      return;
    const data = await requestQuota(modelName, force);
    if (stopped || states.get(state.composer) !== state || state.target.key !== key) return;
    state.quota = data;
    state.quotaKey = key;
    state.quotaAt = Date.now();
    render(state);
  }
  const toneStroke: Record<Tone, string | undefined> = {
    ok: '#10b981',
    warn: '#f59e0b',
    critical: '#ef4444',
    none: undefined,
  };
  function ringSvg(glyph: string, fraction?: number, stroke?: string): string {
    const filled = typeof fraction === 'number' ? Math.max(0, Math.min(1, fraction)) : undefined;
    const arc =
      filled === undefined
        ? ''
        : `<circle cx="12" cy="12" r="9" fill="none" stroke="${stroke || 'currentColor'}" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="56.55" stroke-dashoffset="${(56.55 * (1 - filled)).toFixed(2)}" transform="rotate(-90 12 12)"/>`;
    const size = glyph.length >= 4 ? 6.5 : glyph.length === 3 ? 7.5 : glyph.length === 2 ? 8.5 : 10;
    return `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.2" opacity=".2"/>${arc}<text x="12" y="${(12 + size * 0.36).toFixed(1)}" text-anchor="middle" font-size="${size}" font-weight="700" fill="currentColor">${glyph}</text></svg>`;
  }
  // Anillo minimalista idéntico al botón nativo de Antigravity 2.42 (sin texto central).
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
  function findCustomModel(modelName: string): CustomModelMeta | undefined {
    const clean = modelName.trim().toLowerCase();
    if (!clean) return undefined;
    return customModels.find((m) => {
      const disp = (m.displayName || '').trim().toLowerCase();
      const name = (m.name || '').trim().toLowerCase();
      return (disp && (clean === disp || clean.startsWith(`${disp} (`))) ||
        (name && (clean === name || clean.startsWith(`${name} (`)));
    });
  }
  function isExternalModel(state: State): boolean {
    if (state.quota?.kind === 'external') return true;
    return Boolean(findCustomModel(state.target.modelName));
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
  function renderQuotaRing(
    button: HTMLButtonElement,
    quotaState: string,
    id: QuotaWindowId,
    glyph: string,
    value?: QuotaWindow,
  ): void {
    const measured = quotaState === 'native' || quotaState === 'pool';
    const tone = measured ? toneFor(value) : 'none';
    const fraction = measured && typeof value?.remaining === 'number' ? value.remaining : undefined;
    const svg = ringSvg(glyph, fraction, toneStroke[tone]);
    if (button.innerHTML !== svg) button.innerHTML = svg;
    button.dataset.state = quotaState;
    button.dataset.tone = tone;
    button.dataset.window = id;
    const label = id === 'fiveHour' ? 'Límite de 5 horas' : 'Límite semanal';
    const remaining =
      measured && typeof value?.remaining === 'number'
        ? `${Math.round(value.remaining * 100)} % restante`
        : measured
          ? 'sin datos'
          : quotaState === 'external'
            ? 'modelo externo, no consume cuota'
            : 'sin datos';
    button.setAttribute(
      'aria-label',
      `${label}: ${remaining}${measured && value?.resetAt ? `, ${resetText(value).toLowerCase()}` : ''}`,
    );
  }
  function renderQuota(state: State): void {
    const { ring, five, weekly } = state;
    // En Antigravity 2.42 (slot nativo derecho), nunca duplicamos las esferas legacy 5h/W.
    if (!ring.isConnected || ring.dataset.nativeSlot === 'true') {
      five.remove();
      weekly.remove();
      if (tooltipOwner === ring) renderTooltip(state);
      return;
    }
    if (ring.nextElementSibling !== five) ring.insertAdjacentElement('afterend', five);
    if (five.nextElementSibling !== weekly) five.insertAdjacentElement('afterend', weekly);
    const quota = state.quota;
    const quotaState = !quota ? 'unavailable' : quota.kind;
    const measured = quotaState === 'native' || quotaState === 'pool';
    const data = quota && quota.kind !== 'unavailable' ? quota : undefined;
    renderQuotaRing(five, quotaState, 'fiveHour', '5', measured ? data?.fiveHour : undefined);
    renderQuotaRing(weekly, quotaState, 'weekly', 'W', measured ? data?.weekly : undefined);
    if (tooltipOwner && (tooltipOwner === ring || tooltipOwner === five || tooltipOwner === weekly))
      renderTooltip(state);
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
  function appendRow(container: HTMLElement, label: string, value?: QuotaWindow, disabled = false): void {
    const row = make('div', 'agy-quota-row');
    if (disabled) row.dataset.disabled = 'true';
    const head = make('div', 'agy-quota-row-head');
    const amount = disabled
      ? 'No aplica'
      : value && typeof value.remaining === 'number'
        ? `${Math.round(value.remaining * 100)} % restante`
        : '—';
    head.append(make('span', '', label), make('b', '', amount));
    const track = make('div', 'agy-quota-track');
    const fill = make('div', 'agy-quota-fill');
    fill.dataset.tone = disabled ? 'none' : toneFor(value);
    // A disabled window is a full grey bar: it must never look like fuel left.
    fill.style.width = disabled
      ? '100%'
      : `${typeof value?.remaining === 'number' ? Math.round(value.remaining * 100) : 0}%`;
    track.append(fill);
    row.append(head, track, make('div', 'agy-quota-reset', disabled ? 'No consume esta cuota' : resetText(value)));
    container.append(row);
  }
  function accountRow(label: string, value?: QuotaWindow): HTMLElement {
    const row = make('div', 'agy-quota-account-row');
    row.append(make('span', '', label), make('span', '', value ? percentText(value) : 'Sin datos'));
    return row;
  }
  function appendContext(container: HTMLElement, state: State): void {
    const usage = state.usage;
    const counted =
      (usage?.source === 'measured' || usage?.source === 'estimated') &&
      typeof usage.currentTokens === 'number' &&
      Number.isFinite(usage.currentTokens);
    const count = counted ? usage!.currentTokens! : undefined;
    const limit =
      count !== undefined && usage?.maxTokens && usage.maxTokens > 0 ? usage.maxTokens : count !== undefined ? 1_000_000 : undefined;
    const fraction =
      count !== undefined && limit ? Math.max(0, Math.min(1, count / limit)) : undefined;
    const block = make('div', 'agy-quota-section');
    block.append(make('div', 'agy-quota-section-title', 'Contexto'));
    if (fraction === undefined) {
      block.append(make('div', 'agy-quota-value', 'Sin datos'));
      block.append(make('div', 'agy-quota-detail', 'No se pudo leer el uso real de esta conversación.'));
      container.append(block);
      return;
    }
    block.append(
      make(
        'div',
        'agy-quota-value',
        `${Math.round(fraction * 100)} % usado · ${count!.toLocaleString('en-US')} de ${limit!.toLocaleString('en-US')} tokens`,
      ),
    );
    const track = make('div', 'agy-quota-track');
    const fill = make('div', 'agy-quota-fill');
    fill.dataset.tone = 'none';
    fill.style.width = `${Math.round(fraction * 100)}%`;
    track.append(fill);
    block.append(track);
    const details: string[] = [
      usage?.source === 'measured' ? 'Medido desde la base local' : 'Estimación del transcript visible',
    ];
    if (usage?.source === 'measured') {
      const parts = [
        ['Entrada', usage.promptTokens],
        ['Caché', usage.cachedTokens],
        ['Salida', usage.outputTokens],
        ['Razonamiento', usage.thinkingTokens],
      ] as const;
      for (const [name, value] of parts) {
        if (typeof value === 'number' && value > 0) details.push(`${name} ${value.toLocaleString('en-US')}`);
      }
    } else {
      details.push('el uso real puede ser mayor');
    }
    if (usage?.limitSource === 'configured') details.push('límite configurado');
    else if (usage?.limitSource === 'public-catalog') details.push('límite del catálogo público');
    else if (!usage?.maxTokens) details.push('límite de referencia 1 M');
    block.append(make('div', 'agy-quota-detail', details.join(' · ')));
    const measured = usage?.source === 'measured' ? measuredText(usage.measuredAt) : '';
    if (measured) block.append(make('div', 'agy-quota-detail', `Contexto ${measured.toLowerCase()}`));
    container.append(block);
  }
  function renderNativeReplicaTooltip(state: State): void {
    if (!tooltip) return;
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
      const eta = snap.resetAt ? resetText({ resetAt: snap.resetAt }) : 'Límite alcanzado (HTTP 429)';
      left.append(make('div', 'agy-n242-usage-label', 'Límite del proveedor'), make('div', 'agy-n242-usage-sub', eta));
      right.append(make('span', '', '0% restante'));
      right.insertAdjacentHTML('beforeend', usageCircleSvg(0, 'critical'));
    } else if (snap && snap.limitRequests && snap.remainingRequests !== undefined) {
      const remPct = Math.round((snap.remainingRequests / snap.limitRequests) * 100);
      const tone: Tone = remPct <= 10 ? 'critical' : remPct <= 25 ? 'warn' : 'ok';
      const sub = snap.resetAt
        ? resetText({ resetAt: snap.resetAt })
        : `${snap.remainingRequests}/${snap.limitRequests} solicitudes`;
      left.append(make('div', 'agy-n242-usage-label', 'Límite de solicitudes'), make('div', 'agy-n242-usage-sub', sub));
      right.append(make('span', '', `${remPct}% restante`));
      right.insertAdjacentHTML('beforeend', usageCircleSvg(remPct, tone));
    } else if (snap && snap.limitTokens && snap.remainingTokens !== undefined) {
      const remPct = Math.round((snap.remainingTokens / snap.limitTokens) * 100);
      const tone: Tone = remPct <= 10 ? 'critical' : remPct <= 25 ? 'warn' : 'ok';
      const sub = snap.resetAt ? resetText({ resetAt: snap.resetAt }) : 'Reportado por el proveedor';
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
  function renderTooltip(state: State): void {
    if (!tooltip || tooltip.hidden) return;
    tooltip.replaceChildren();
    if (state.ring.dataset.nativeSlot === 'true') {
      renderNativeReplicaTooltip(state);
      return;
    }
    const quota = state.quota;
    const model = state.target.modelName || 'Modelo actual';
    const head = make('div', 'agy-quota-head');
    const title = make('span', 'agy-quota-title', model);
    title.title = model;
    head.append(title);
    const tag =
      !quota || quota.kind === 'unavailable'
        ? 'Sin datos'
        : quota.kind === 'pool'
          ? `Pool · ${quota.accounts.length} ${quota.accounts.length === 1 ? 'cuenta' : 'cuentas'}`
          : quota.kind === 'external'
            ? 'Modelo externo'
            : 'Cuota de Gemini';
    head.append(make('span', 'agy-quota-tag', tag));
    tooltip.append(head);
    appendContext(tooltip, state);
    if (!quota) {
      tooltip.append(make('p', 'agy-quota-note', 'Cuota no disponible.'));
      return;
    }
    if (quota.kind === 'unavailable') {
      tooltip.append(make('p', 'agy-quota-note', reasonText(quota.reason)));
      return;
    }
    const external = quota.kind === 'external';
    if (external) {
      tooltip.append(
        make(
          'p',
          'agy-quota-note',
          'Modelo externo: no consume la cuota de Gemini. Las ventanas de cuota están desactivadas.',
        ),
      );
    } else {
      tooltip.append(make('p', 'agy-quota-note', 'Consumo restante de cada ventana.'));
    }
    appendRow(tooltip, '5 h', external ? undefined : quota.fiveHour, external);
    appendRow(tooltip, 'Semanal', external ? undefined : quota.weekly, external);
    if (quota.kind === 'pool') {
      for (const account of quota.accounts) {
        const block = make('div', 'agy-quota-account');
        const accountHead = make('div', 'agy-quota-account-head');
        accountHead.append(
          make('span', '', account.label || account.id),
          make('span', 'agy-quota-account-state', account.stale ? 'Sin medición reciente' : statusText(account.status)),
        );
        block.append(accountHead, accountRow('5 h', account.fiveHour), accountRow('Semanal', account.weekly));
        tooltip.append(block);
      }
    }
    const measured = measuredText(quota.measuredAt);
    if (measured) tooltip.append(make('div', 'agy-quota-footer', measured));
    else if (quota.kind !== 'external')
      tooltip.append(make('div', 'agy-quota-footer', 'Sin fecha de última actualización.'));
  }
  function positionTooltip(): void {
    if (!tooltip || !tooltipOwner) return;
    const rect = tooltipOwner.getBoundingClientRect();
    const width = tooltip.offsetWidth || 340;
    const height = tooltip.offsetHeight || 0;
    const margin = 8;
    let left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
    let top = rect.top - height - margin;
    if (top < margin) top = rect.bottom + margin;
    if (top + height > window.innerHeight - margin) top = Math.max(margin, window.innerHeight - height - margin);
    tooltip.style.left = `${Math.round(left)}px`;
    tooltip.style.top = `${Math.round(top)}px`;
  }
  function showQuotaTooltip(state: State, owner: HTMLElement): void {
    if (stopped) return;
    tooltipOwner = owner;
    const element = ensureTooltip();
    element.hidden = false;
    renderTooltip(state);
    positionTooltip();
  }
  function hideQuotaTooltip(): void {
    tooltipOwner = undefined;
    if (!tooltip) return;
    tooltip.hidden = true;
    tooltip.replaceChildren();
  }
  const visible = (element: HTMLElement) => {
    for (let current: HTMLElement | null = element; current; current = current.parentElement) {
      if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
      const style = window.getComputedStyle(current);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  };
  const text = (element: HTMLElement) => (element.textContent || '').replace(/[▾▲▼◂▸◀▶]/g, '').replace(/\s+/g, ' ').trim();
  const idFrom = (value: unknown): string | undefined => typeof value === 'string' && uuid.test(value) ? value : undefined;
  const composers = () => {
    // Native 2.23 also puts .no-focus-agent-input on the model toolbar itself.
    // A composer must contain an editor; a styling class alone is not an editor.
    const editorSelector = 'textarea, [role="combobox"][contenteditable="true"]';
    const candidates = Array.from(document.querySelectorAll<HTMLElement>(composerSelector))
      .filter((candidate) => visible(candidate) && (candidate.matches(editorSelector) || candidate.querySelector(editorSelector)));
    return candidates
      .filter((candidate) => !candidates.some((other) => other !== candidate && candidate.contains(other)))
      .sort((a, b) => Number(b.matches(editorSelector)) - Number(a.matches(editorSelector)));
  };

  function conversationIdentity(element: HTMLElement): string | undefined {
    for (const attr of ['data-conversation-id', 'data-cascade-id']) {
      const id = idFrom(element.getAttribute(attr));
      if (id) return id;
    }
    // Only named conversation properties are identities. Never accept arbitrary React UUIDs,
    // message IDs, tool IDs, storage entries, or the most recently modified conversation.
    try {
      const key = Object.keys(element).find((name) => name.startsWith('__reactFiber') || name.startsWith('__reactInternalInstance'));
      let fiber = key ? (element as unknown as Record<string, ConversationFiber>)[key] : undefined;
      for (let depth = 0; fiber && depth < 80; depth++, fiber = fiber.return) {
        const props = fiber.memoizedProps;
        if (!props || typeof props !== 'object') continue;
        for (const value of [
          props.conversationId, props.cascadeId, props.activeConversationId, props.currentConversationId,
          props.conversation?.id, props.cascade?.id,
        ]) {
          const id = idFrom(value);
          if (id) return id;
        }
      }
    } catch {
      /* Unknown React layout: leave identity unavailable. */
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
      /\b(add|attach|agregar|añadir|adjuntar|plus|mention|mencionar|upload|file|archivo|image|imagen|voice|voz|mic|microphone|micrófono|dictat|record|grabar|audio|send|enviar|submit|stop|detener|cancel|cancelar|permission|permiso|turbo|review|plan|model[-_]?selector)\b/i.test(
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
        node.hasAttribute('data-agy-quota-ring') ||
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
    // Fallback estructural 2.42: botón de icono (sin <circle> ni etiqueta de contexto/cuota) junto a Turbo/Permisos.
    const permBtn = candidates.find((node) => /\b(turbo|permission|permiso|review)\b/i.test(`${node.getAttribute('aria-label') || ''} ${text(node)}`));
    if (permBtn?.parentElement) {
      const rightSiblings = Array.from(permBtn.parentElement.querySelectorAll<HTMLElement>('button, [role="button"]')).filter(
        (el) => {
          if (
            el === permBtn ||
            el === trigger ||
            !visible(el) ||
            el.hasAttribute('data-agy-context-ring') ||
            el.hasAttribute('data-agy-quota-ring') ||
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

  function hasModern242Controls(
    scope: HTMLElement,
    trigger: HTMLElement,
    voiceButton?: HTMLElement,
    nativeIndicator?: HTMLElement,
  ): boolean {
    if (nativeIndicator || voiceButton) return true;
    return Array.from(scope.querySelectorAll<HTMLElement>('button, [role="button"]')).some((node) => {
      if (
        node === trigger ||
        node.hasAttribute('data-agy-context-ring') ||
        node.hasAttribute('data-agy-quota-ring') ||
        !visible(node)
      )
        return false;
      const meta = `${node.getAttribute('data-testid') || ''} ${node.getAttribute('aria-label') || ''} ${node.getAttribute('title') || ''} ${text(node)}`;
      return /\b(turbo|permission|permiso|review|send|enviar|voice|voz|mic|micrófono|dictar|grabar)\b/i.test(meta) || node.getAttribute('type') === 'submit';
    });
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
        node.hasAttribute('data-agy-quota-ring') ||
        node.closest('[data-agy-quota-tooltip]')
      )
        return false;
      // Si lo ocultamos nosotros por modelo externo, sigue siendo el indicador nativo de este composer.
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
    // Heurística estructural de Antigravity 2.42: botón circular con SVG <circle> sin texto,
    // ubicado junto al botón de grabar audio/voz o permisos/enviar (nunca el botón + de agregar contexto).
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
      const afterVoice = structural.find(
        (node) => Boolean(voiceButton.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING),
      );
      if (afterVoice) return afterVoice;
    }
    return structural[0];
  }

  function readTarget(composer: HTMLElement): Target | undefined {
    if (!composer.isConnected || !visible(composer)) return undefined;
    let scope = composer;
    let trigger = scope.querySelector<HTMLElement>(triggerSelector);
    // Standalone 2.23 uses a Lexical contenteditable. Its model toolbar is a sibling,
    // so stop at the closest container with one model control instead of searching the page.
    if (composer.matches('[data-lexical-editor], [contenteditable="true"]')) {
      for (let depth = 0; !trigger && depth < 6 && scope.parentElement && scope.parentElement !== document.body; depth++) {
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
        if (!name || name.length > 120 || /attach|add context|mention|send|submit/i.test(button.getAttribute('aria-label') || '')) return false;
        return customNames.includes(name.toLowerCase()) ||
          (/\b(gemini|claude|sonnet|opus|haiku|gpt|deepseek|qwen|llama|mistral)\b/i.test(name) &&
            !!button.querySelector('svg, .codicon-chevron-down'));
      });
    }
    if (!trigger || !visible(trigger)) return undefined;
    const modelName = text(trigger);
    if (!modelName) return undefined;
    const voiceButton = findVoiceButton(scope, trigger);
    const nativeIndicator = findNativeContextIndicator(scope, trigger, voiceButton);
    const modern242 = hasModern242Controls(scope, trigger, voiceButton, nativeIndicator);
    let conversationId = conversationIdentity(composer) || conversationIdentity(trigger);
    const panel = composer.closest<HTMLElement>('[data-testid="conversation-view"], [data-testid="cascade-view"], [data-conversation-id], [data-cascade-id]');
    if (!conversationId && panel) conversationId = conversationIdentity(panel);
    // A route identifies only the sole composer; multi-pane/subagent views need their own IDs.
    if (!conversationId && composers().length === 1) {
      const route = `${window.location.pathname} ${window.location.hash}`;
      conversationId = idFrom(route.match(/(?:\/c\/|\/conversation\/)([a-f0-9-]{36})(?:[/?#\s]|$)/i)?.[1]);
    }
    return { trigger, nativeIndicator, voiceButton, modern242, modelName, conversationId, key: `${conversationId || ''}\n${modelName}` };
  }

  function render(state: State): void {
    const { usage, target, ring } = state;
    const nativeIndicator = target.nativeIndicator;
    const external = isExternalModel(state);

    // Antigravity 2.42+: en modelos nativos (incluidos chats nuevos donde el indicador nativo aún no aparece),
    // nunca inyectamos las 3 esferas antiguas (—, 5, W).
    if (target.modern242 && !external) {
      restoreHiddenNative(state);
      delete ring.dataset.nativeSlot;
      if (tooltipOwner === ring || tooltipOwner === state.five || tooltipOwner === state.weekly) hideQuotaTooltip();
      ring.remove();
      state.five.remove();
      state.weekly.remove();
      return;
    }

    const measured =
      usage?.source === 'measured' && typeof usage.currentTokens === 'number' && Number.isFinite(usage.currentTokens);
    const estimated =
      usage?.source === 'estimated' && typeof usage.currentTokens === 'number' && Number.isFinite(usage.currentTokens);
    const counted = measured || estimated;
    const count = counted ? usage!.currentTokens! : undefined;
    const limit =
      count === undefined ? undefined : usage?.maxTokens && usage.maxTokens > 0 ? usage.maxTokens : 1_000_000;
    const fraction = count !== undefined && limit ? Math.max(0, Math.min(1, count / limit)) : undefined;
    let description = measured
      ? `Contexto medido: ${count!.toLocaleString('en-US')} tokens usados`
      : estimated
        ? `Estimación del transcript visible: ~${count!.toLocaleString('en-US')} tokens`
        : 'Uso de contexto no disponible';
    if (fraction !== undefined) description += ` (${Math.round(fraction * 100)} %)`;
    if (limit)
      description += ` de ${limit.toLocaleString('en-US')} de límite de contexto (${
        usage?.limitSource === 'configured'
          ? 'configurado'
          : usage?.limitSource === 'public-catalog'
            ? 'catálogo público'
            : 'referencia'
      })`;
    description += measured
      ? '.'
      : '. No incluye prompts ocultos, definiciones de herramientas ni imágenes; el uso real puede ser mayor.';
    if (!target.conversationId) description += ' No se pudo identificar la conversación abierta.';
    if (!usage?.maxTokens && counted)
      description += ' Haz clic para buscar el límite exacto del modelo en el catálogo público.';
    // A single custom tooltip replaces the native title so all three spheres
    // always open the same card.
    if (ring.title) ring.removeAttribute('title');
    if (ring.getAttribute('aria-label') !== description) ring.setAttribute('aria-label', description);

    const voiceButton = target.voiceButton;
    if (external && (voiceButton || nativeIndicator)) {
      // Misma posición y estética que el medidor nativo de 2.42: siempre a la derecha de grabar audio (si existe).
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
      const anchor = voiceButton || nativeIndicator!;
      if (anchor.nextElementSibling !== ring) anchor.insertAdjacentElement('afterend', ring);
      refreshProviderLimits();
      renderQuota(state);
      return;
    }

    restoreHiddenNative(state);
    delete ring.dataset.nativeSlot;
    const glyph = fraction === undefined ? '—' : String(Math.round(fraction * 100));
    const svg = ringSvg(glyph, fraction);
    if (ring.innerHTML !== svg) ring.innerHTML = svg;
    const parent = target.trigger.parentElement;
    if (parent) {
      if (!parent.hasAttribute('data-agy-context-toolbar')) parent.setAttribute('data-agy-context-toolbar', '');
      toolbarParents.add(parent);
    }
    if (target.trigger.nextElementSibling !== ring) target.trigger.insertAdjacentElement('afterend', ring);
    renderQuota(state);
  }

  async function request(state: State, force = false): Promise<void> {
    if (stopped || states.get(state.composer) !== state) return;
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
        state.quota = undefined;
        state.quotaKey = undefined;
        state.quotaAt = 0;
        state.lastRequest = 0;
        state.queued = true;
        render(state);
        void loadQuota(state, true);
        return;
      }
      if (usage.conversationId && usage.conversationId !== requested.conversationId) return;
      state.target = current;
      if (typeof usage.maxTokens === 'number' && Number.isSafeInteger(usage.maxTokens) && usage.maxTokens > 0) {
        if (usage.limitSource === 'public-catalog')
          limits.set(requested.modelName, { maxTokens: usage.maxTokens, limitSource: usage.limitSource, expires: Date.now() + 300_000 });
      } else {
        const cached = limits.get(requested.modelName);
        if (cached && Date.now() < cached.expires) Object.assign(usage, { maxTokens: cached.maxTokens, limitSource: cached.limitSource });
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
      void ipcRenderer.invoke('storage:get-custom-models').then((models: CustomModelMeta[]) => {
        customModels = Array.isArray(models) ? models : [];
        customNames = customModels.flatMap((model) => [model.displayName, model.name])
          .filter((name): name is string => typeof name === 'string').map((name) => name.toLowerCase());
        schedule();
      }).catch(() => {}).finally(() => { namesPending = false; });
    }
    // One trigger owns one ring, even if future native DOM changes provide
    // several plausible composer containers for the same model control.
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
        if (tooltipOwner === state.ring || tooltipOwner === state.five || tooltipOwner === state.weekly)
          hideQuotaTooltip();
        restoreHiddenNative(state);
        state.ring.remove();
        state.five.remove();
        state.weekly.remove();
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
        ring.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;padding:0;border:0;background:transparent;color:rgba(255,255,255,.85);cursor:help;';
        const five = document.createElement('button');
        five.type = 'button';
        five.dataset.agyQuotaRing = '';
        five.dataset.window = 'fiveHour';
        five.setAttribute('aria-label', 'Límite de 5 horas');
        const weekly = document.createElement('button');
        weekly.type = 'button';
        weekly.dataset.agyQuotaRing = '';
        weekly.dataset.window = 'weekly';
        weekly.setAttribute('aria-label', 'Límite semanal');
        state = { composer, target, ring, five, weekly, inFlight: false, queued: false, discover: false, lastRequest: 0 };
        const ownState = state;
        ring.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (ring.dataset.nativeSlot === 'true') {
            if (tooltipOwner === ring) hideQuotaTooltip();
            else {
              refreshProviderLimits();
              showQuotaTooltip(ownState, ring);
            }
          }
          ownState.discover = !ownState.usage?.maxTokens;
          void request(ownState, true);
        });
        ring.addEventListener('mousedown', (event) => event.stopPropagation());
        ring.addEventListener('mouseenter', () => showQuotaTooltip(ownState, ring));
        ring.addEventListener('mouseleave', hideQuotaTooltip);
        ring.addEventListener('focus', () => showQuotaTooltip(ownState, ring));
        ring.addEventListener('blur', hideQuotaTooltip);
        // Both quota spheres share one tooltip; clicking toggles it so touch
        // devices and keyboard users can read it without hovering.
        for (const sphere of [five, weekly]) {
          sphere.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (tooltipOwner === sphere) hideQuotaTooltip();
            else showQuotaTooltip(ownState, sphere);
          });
          sphere.addEventListener('mousedown', (event) => event.stopPropagation());
          sphere.addEventListener('mouseenter', () => showQuotaTooltip(ownState, sphere));
          sphere.addEventListener('mouseleave', hideQuotaTooltip);
          sphere.addEventListener('focus', () => showQuotaTooltip(ownState, sphere));
          sphere.addEventListener('blur', hideQuotaTooltip);
        }
        states.set(composer, state);
        changed = true;
      } else if (state.target.key !== target.key) {
        state.usage = undefined;
        state.quota = undefined;
        state.quotaKey = undefined;
        state.quotaAt = 0;
        state.lastRequest = 0;
        changed = true;
      }
      state.target = target;
      render(state);
      void request(state, force || changed);
      void loadQuota(state, changed);
    }
  }

  function schedule(): void {
    if (stopped || debounce) return;
    debounce = setTimeout(() => { debounce = undefined; refresh(); }, 100);
  }
  const observer = new MutationObserver((records) => {
    if (
      records.some(
        (record) =>
          !(
            record.target instanceof Element &&
            record.target.closest('[data-agy-context-ring], [data-agy-quota-ring], [data-agy-quota-tooltip]')
          ),
      )
    )
      schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ['class', 'hidden', 'aria-hidden', 'data-conversation-id', 'data-cascade-id'] });
  const focus = () => refresh(true);
  const route = () => refresh(true);
  const reposition = () => {
    if (tooltipOwner) positionTooltip();
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') hideQuotaTooltip();
  };
  window.addEventListener('focus', focus);
  window.addEventListener('popstate', route);
  window.addEventListener('hashchange', route);
  window.addEventListener('scroll', reposition, true);
  window.addEventListener('resize', reposition);
  window.addEventListener('keydown', escape);
  // Polling also catches transcript appends with no renderer DOM change and missed SPA route events.
  const poll = setInterval(() => refresh(), 5000);
  // Countdowns and "measured N min ago" labels stay honest without new IPC reads.
  const quotaTick = setInterval(() => {
    for (const state of states.values()) renderQuota(state);
  }, 30_000);
  window.addEventListener('pagehide', () => {
    stopped = true;
    observer.disconnect();
    if (debounce) clearTimeout(debounce);
    clearInterval(poll);
    clearInterval(quotaTick);
    window.removeEventListener('focus', focus);
    window.removeEventListener('popstate', route);
    window.removeEventListener('hashchange', route);
    window.removeEventListener('scroll', reposition, true);
    window.removeEventListener('resize', reposition);
    window.removeEventListener('keydown', escape);
    hideQuotaTooltip();
    tooltip?.remove();
    tooltip = undefined;
    for (const state of states.values()) {
      restoreHiddenNative(state);
      state.ring.remove();
      state.five.remove();
      state.weekly.remove();
    }
    states.clear();
    quotaCache.clear();
    quotaPending.clear();
    for (const parent of toolbarParents) parent.removeAttribute('data-agy-context-toolbar');
    toolbarParents.clear();
    style.remove();
  }, { once: true });
  refresh();
});
