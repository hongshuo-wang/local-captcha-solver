import type { ImageCapture } from './image-capture';
import type { ImageAccess } from './image-access';
import { isImageCaptureArea } from '../core/image-capture';
import type { InferenceHost } from './inference-host';
import { DEFAULT_SETTINGS, hostnameForPage, isRecognitionShortcut, normalizeHostname, type RecognitionShortcut, type SettingsStore } from '../platform/settings-store';
import { permissionOriginsForPage } from '../platform/permissions';
import { isInferenceRequest } from '../ocr/protocol';
import type { RecognitionMode } from '../core/types';
import type { EnableRegistrationOptions } from './content-registration';
import type { DiagnosticContext, ModelStatusStore, WorkflowActivityOutcome } from './model-status';
import type { SliderActivity, SliderResultState, SliderRunResult, SliderSolver } from '../slider/types';
import { bindingScope, isBindingKind, normalizeBinding, type BindingStore, type CaptchaBinding } from '../platform/binding-store';
import { parseBindingDiagnostic } from '../platform/binding-diagnostics';

export interface RuntimeSender { tab?: { id?: number; url?: string; windowId?: number }; url?: string; frameId?: number; }
export interface RuntimeRouterAdapter {
  permissions: {
    contains(details: { origins?: readonly string[]; permissions?: readonly string[] }): Promise<boolean>;
  };
  imageCapture: ImageCapture;
  imageAccess?: ImageAccess;
  openSliderSettings?(): Promise<boolean>;
  inferenceHost: InferenceHost;
  modelStatus: ModelStatusStore;
  siteState: {
    isEnabled(pageUrl: string): Promise<boolean>;
    enablePage(pageUrl: string, options?: EnableRegistrationOptions): Promise<unknown>;
    disablePage(pageUrl: string): Promise<unknown>;
    reconcile?(): Promise<void>;
  };
  settings?: Pick<SettingsStore, 'read' | 'setCopyOnNoField' | 'setAutoFill' | 'setRecognitionShortcut'> &
    Partial<Pick<SettingsStore, 'isSliderEnabled' | 'setSliderEnabled'>>;
  sliderSolver?: SliderSolver;
  bindings?: BindingStore;
  activeTab(): Promise<{ id?: number; url?: string; windowId?: number } | undefined>;
}

interface WarmupRunState {
  active?: Promise<void>;
  generation: number;
}

const warmupStates = new WeakMap<object, WarmupRunState>();

export function runWarmup(
  adapter: Pick<RuntimeRouterAdapter, 'inferenceHost' | 'modelStatus'>,
  options: { force?: boolean } = {},
): Promise<void> | undefined {
  const warmup = adapter.inferenceHost.warmup;
  if (warmup === undefined) return undefined;
  const stateKey = adapter.modelStatus as object;
  const state = warmupStates.get(stateKey) ?? { generation: 0 };
  warmupStates.set(stateKey, state);
  const status = adapter.modelStatus.snapshot().status;
  if (!options.force && (status === 'ready' || (status === 'loading' && state.active !== undefined))) return state.active;
  const generation = ++state.generation;
  adapter.modelStatus.beginWarmup();
  const promise = Promise.resolve().then(() => warmup.call(adapter.inferenceHost)).then(
    () => {
      if (state.generation === generation) adapter.modelStatus.warmupReady();
    },
    (error: unknown) => {
      if (state.generation === generation) adapter.modelStatus.warmupFailed(error instanceof Error ? error.message : 'warmup failed');
      throw error;
    },
  );
  state.active = promise;
  promise.then(
    () => { if (state.active === promise) state.active = undefined; },
    () => { if (state.active === promise) state.active = undefined; },
  );
  return promise;
}

export interface RuntimeRouter { handle(message: unknown, sender: RuntimeSender): Promise<unknown | undefined>; }

function pageOrigin(pageUrl: unknown): string | undefined {
  if (typeof pageUrl !== 'string') return undefined;
  try {
    hostnameForPage(pageUrl);
    return new URL(pageUrl).origin;
  } catch { return undefined; }
}

function permissionOriginForPage(pageUrl: string): string | undefined {
  try {
    const url = new URL(pageUrl);
    return `${url.protocol}//${hostnameForPage(pageUrl)}/*`;
  } catch { return undefined; }
}

function senderPage(sender: RuntimeSender): string | undefined {
  const tabPage = sender.tab?.url;
  const tabOrigin = pageOrigin(tabPage);
  if (sender.tab?.id === undefined || tabPage === undefined || tabOrigin === undefined) return undefined;
  if (sender.url !== undefined && pageOrigin(sender.url) !== tabOrigin) return undefined;
  return sender.url ?? tabPage;
}

function frameSender(sender: RuntimeSender): { tabId: number; pageUrl: string; windowId?: number; frameId: number; frameUrl: string } | undefined {
  if (sender.tab?.id === undefined || sender.tab.url === undefined || sender.frameId === undefined || sender.frameId === 0 || sender.url === undefined) return undefined;
  try {
    hostnameForPage(sender.tab.url);
    hostnameForPage(sender.url);
    return { tabId: sender.tab.id, pageUrl: sender.tab.url, windowId: sender.tab.windowId, frameId: sender.frameId, frameUrl: sender.url };
  } catch { return undefined; }
}

/** The document a binding sent by this sender belongs to: the tab page in the top frame, the frame's own document inside a subframe. */
function senderScopeUrl(sender: RuntimeSender): string | undefined {
  if ((sender.frameId ?? 0) !== 0) return frameSender(sender)?.frameUrl;
  if (sender.tab === undefined || isExtensionDocumentUrl(sender.url)) return undefined;
  const page = senderPage(sender);
  if (page === undefined || sender.tab.url === undefined || bindingScope(page) !== bindingScope(sender.tab.url)) return undefined;
  return page;
}

function activitySite(sender: RuntimeSender): { site: string; frameSite?: string; frameId?: number } | undefined {
  const tabPage = sender.tab?.url;
  const tabOrigin = pageOrigin(tabPage);
  if (sender.tab?.id === undefined || tabPage === undefined || tabOrigin === undefined) return undefined;
  const site = hostnameForPage(tabPage);
  if ((sender.frameId ?? 0) === 0 || sender.url === undefined || pageOrigin(sender.url) === tabOrigin) return { site };
  try {
    return { site, frameSite: hostnameForPage(sender.url), frameId: sender.frameId };
  } catch { return { site }; }
}

function isExtensionDocumentUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'chrome-extension:' || protocol === 'moz-extension:' || protocol === 'edge-extension:' || protocol === 'extension:';
  } catch { return false; }
}

function canManageDiagnostics(sender: RuntimeSender): boolean {
  if (sender.tab === undefined) return true;
  return isExtensionDocumentUrl(sender.url) && isExtensionDocumentUrl(sender.tab.url);
}

function recognitionError(error: unknown): { type: 'captcha:recognition-error'; code: 'model_unavailable' | 'recognition_failed' } {
  return { type: 'captcha:recognition-error', code: typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === 'model_unavailable' ? 'model_unavailable' : 'recognition_failed' };
}

function isWorkflowActivity(value: unknown): value is WorkflowActivityOutcome {
  return value === 'filled' || value === 'confirmation' || value === 'copied' || value === 'no_field' || value === 'failed' || value === 'skipped';
}

function diagnosticContext(value: unknown): DiagnosticContext {
  if (typeof value !== 'object' || value === null) return {};
  const candidate = value as Record<string, unknown>;
  const trigger = candidate.trigger === 'automatic' || candidate.trigger === 'explicit' || candidate.trigger === 'context' ? candidate.trigger : undefined;
  const match = candidate.match === 'unique' || candidate.match === 'ambiguous' || candidate.match === 'none' ? candidate.match : undefined;
  const text = (key: string) => typeof candidate[key] === 'string' ? candidate[key] as string : undefined;
  const number = (key: string) => typeof candidate[key] === 'number' && Number.isFinite(candidate[key]) ? candidate[key] as number : undefined;
  const flag = (key: string) => candidate[key] === true ? true : undefined;
  return {
    ...(trigger === undefined ? {} : { trigger }),
    ...(text('candidateId') === undefined ? {} : { candidateId: text('candidateId') }),
    ...(number('width') === undefined ? {} : { width: number('width') }),
    ...(number('height') === undefined ? {} : { height: number('height') }),
    ...(text('source') === undefined ? {} : { source: text('source') }),
    ...(text('sourceHost') === undefined ? {} : { sourceHost: text('sourceHost') }),
    ...(number('score') === undefined ? {} : { score: number('score') }),
    ...(text('attrMatch') === undefined ? {} : { attrMatch: text('attrMatch') }),
    ...(text('nearbyMatch') === undefined ? {} : { nearbyMatch: text('nearbyMatch') }),
    ...(text('scoreReasons') === undefined ? {} : { scoreReasons: text('scoreReasons') }),
    ...(flag('inForm') === undefined ? {} : { inForm: flag('inForm') }),
    ...(flag('nearShortInput') === undefined ? {} : { nearShortInput: flag('nearShortInput') }),
    ...(text('recognizedText') === undefined ? {} : { recognizedText: text('recognizedText') }),
    ...(text('fillValue') === undefined ? {} : { fillValue: text('fillValue') }),
    ...(number('confidence') === undefined ? {} : { confidence: number('confidence') }),
    ...(number('confidenceThreshold') === undefined ? {} : { confidenceThreshold: number('confidenceThreshold') }),
    ...(match === undefined ? {} : { match }),
    ...(text('reason') === undefined ? {} : { reason: text('reason') }),
  };
}

export function createRuntimeRouter(adapter: RuntimeRouterAdapter): RuntimeRouter {
  interface TrackedSliderActivity extends SliderActivity {
    generation: number;
    pageUrl: string;
  }

  const sliderActivities = new Map<number, TrackedSliderActivity>();
  const sliderRuns = new Map<string, Promise<SliderRunResult>>();
  /** Keyed by tab and frame: a page can host several verification frames, and one must not shadow another. */
  const sliderFrames = new Map<string, { tabId: number; frameId: number; frameUrl: string; pageUrl: string; at: number }>();
  const frameKey = (tabId: number, frameId: number): string => `${tabId}|${frameId}`;
  const rememberFrame = (entry: { tabId: number; frameId: number; frameUrl: string; pageUrl: string }): void => {
    sliderFrames.set(frameKey(entry.tabId, entry.frameId), { ...entry, at: Date.now() });
  };
  /** The single recently registered frame for this page, or `ambiguous` when several are candidates. */
  const recentFrameFor = (tabId: number, pageUrl: string): { frameId: number; frameUrl: string } | 'ambiguous' | undefined => {
    const candidates = [...sliderFrames.values()].filter((entry) => entry.tabId === tabId && entry.pageUrl === pageUrl && Date.now() - entry.at < 120_000);
    if (candidates.length === 0) return undefined;
    if (candidates.length > 1) return 'ambiguous';
    return { frameId: candidates[0]!.frameId, frameUrl: candidates[0]!.frameUrl };
  };
  const sliderActivityLifetimeMs = { running: 30_000, terminal: 120_000 } as const;
  let sliderRunGeneration = 0;
  const startWarmup = (): void => {
    void runWarmup(adapter)?.catch(() => undefined);
  };
  const currentPage = async (sender: RuntimeSender): Promise<string | undefined> => {
    if (sender.tab !== undefined && !isExtensionDocumentUrl(sender.url)) return senderPage(sender);
    const tab = await adapter.activeTab();
    return typeof tab?.url === 'string' && pageOrigin(tab.url) !== undefined ? tab.url : undefined;
  };
  const sliderActivityFor = (tab: { id: number; url: string }): SliderActivity | undefined => {
    const activity = sliderActivities.get(tab.id);
    if (activity === undefined) return undefined;
    const lifetime = activity.state === 'running' ? sliderActivityLifetimeMs.running : sliderActivityLifetimeMs.terminal;
    if (activity.pageUrl !== tab.url || Date.now() - activity.at > lifetime) {
      sliderActivities.delete(tab.id);
      return undefined;
    }
    const { generation: _generation, pageUrl: _pageUrl, ...visible } = activity;
    return visible;
  };
  const executeSlider = async (
    tab: { id: number; url: string; windowId?: number; frameId?: number; frameUrl?: string },
    trigger: 'manual' | 'automatic',
    expectedRevision?: string,
  ): Promise<SliderRunResult> => {
    const startedAt = performance.now();
    const generation = ++sliderRunGeneration;
    sliderActivities.set(tab.id, { state: 'running', trigger, at: Date.now(), generation, pageUrl: tab.url });
    let result: SliderRunResult;
    try {
      result = await adapter.sliderSolver!.solve(tab, trigger, expectedRevision);
    } catch (error) {
      console.error('Slider solver failed', error);
      result = { state: 'failed', reason: 'solver-error' };
    }
    adapter.modelStatus.sliderCompleted({
      site: hostnameForPage(tab.url),
      trigger,
      ...result.diagnostic,
      state: result.state,
      confidence: result.confidence,
      reason: result.reason,
      durationMs: performance.now() - startedAt,
    });
    if (result.state === 'policy-blocked') {
      sliderActivities.delete(tab.id);
    } else if (sliderActivities.get(tab.id)?.generation === generation) {
      sliderActivities.set(tab.id, { state: result.state, confidence: result.confidence, reason: result.reason, trigger, at: Date.now(), generation, pageUrl: tab.url });
    }
    return result;
  };
  const sliderRunKey = (
    tab: { id: number; frameId?: number },
    trigger: 'manual' | 'automatic',
    expectedRevision: string | undefined,
  ): string => `${tab.id}|${tab.frameId ?? 0}|${trigger}|${expectedRevision ?? 'any'}`;
  const runSlider = (
    tab: { id: number; url: string; windowId?: number; frameId?: number; frameUrl?: string },
    trigger: 'manual' | 'automatic',
    expectedRevision?: string,
  ): Promise<SliderRunResult> => {
    const key = sliderRunKey(tab, trigger, expectedRevision);
    const active = sliderRuns.get(key);
    if (active !== undefined) return active;
    // One run per tab: a second debugger attach on the same tab would fail. A different request gets
    // its own honest answer instead of the outcome of someone else's run.
    const busy = [...sliderRuns.keys()].some((existing) => existing.startsWith(`${tab.id}|`));
    if (busy) return Promise.resolve({ state: 'uncertain', reason: 'run-in-progress' });
    const pending = executeSlider(tab, trigger, expectedRevision);
    sliderRuns.set(key, pending);
    pending.then(
      () => { if (sliderRuns.get(key) === pending) sliderRuns.delete(key); },
      () => { if (sliderRuns.get(key) === pending) sliderRuns.delete(key); },
    );
    return pending;
  };

  const pageActions = new Map<string, (tabId: number) => Promise<boolean> | undefined>([
    ['captcha:open-image-access', (tabId) => adapter.imageAccess?.open(tabId)],
    ['captcha:open-slider-settings', () => adapter.openSliderSettings?.()],
  ]);
  return {
    async handle(message: unknown, sender: RuntimeSender): Promise<unknown | undefined> {
      if (message === null || typeof message !== 'object' || !('type' in message)) return undefined;
      const request = message as { type?: unknown; area?: unknown; tabId?: unknown; pageUrl?: unknown; requestId?: unknown; scope?: unknown; url?: unknown; imageDataUrl?: unknown; revision?: unknown; modes?: unknown; enabled?: unknown; hostname?: unknown; permissionAlreadyGranted?: unknown; copyOnNoField?: unknown; autoFill?: unknown; recognitionShortcut?: unknown; outcome?: unknown; diagnostic?: unknown; trigger?: unknown; binding?: unknown; kind?: unknown };
      if (request.type === 'captcha:register-slider-frame') {
        const frame = frameSender(sender);
        if (frame === undefined) return { registered: false };
        rememberFrame(frame);
        return { registered: true };
      }
      if (request.type === 'captcha:get-slider-frame-state') {
        const frame = frameSender(sender);
        if (frame === undefined || adapter.sliderSolver === undefined) return { supported: false, enabled: false };
        return { supported: true, enabled: await adapter.settings?.isSliderEnabled?.(frame.pageUrl) ?? false };
      }
      if (request.type === 'captcha:record-slider-diagnostic') {
        const frame = frameSender(sender);
        const page = senderPage(sender) ?? frame?.pageUrl;
        const state = request.outcome === 'not-found' || request.outcome === 'unsupported' ? request.outcome : undefined;
        if (page === undefined || state === undefined) return { recorded: false };
        adapter.modelStatus.sliderCompleted({
          site: hostnameForPage(page),
          trigger: 'automatic',
          state,
          phase: 'discovery',
          reason: typeof request.diagnostic === 'object' && request.diagnostic !== null && typeof (request.diagnostic as { reason?: unknown }).reason === 'string'
            ? (request.diagnostic as { reason: string }).reason
            : undefined,
          ...(frame === undefined ? {} : { frameId: frame.frameId, frameSite: frame.frameUrl }),
          durationMs: 0,
        });
        return { recorded: await adapter.modelStatus.flush() };
      }
      if (request.type === 'captcha:cancel-slider') {
        if (senderPage(sender) === undefined || sender.tab?.id === undefined || (sender.frameId ?? 0) !== 0) return { cancelled: false };
        adapter.sliderSolver?.cancel?.(sender.tab.id);
        return { cancelled: true };
      }
      if (request.type === 'captcha:list-bindings') {
        if (!canManageDiagnostics(sender) || adapter.bindings === undefined) return { ok: false };
        try { return { ok: true, bindings: await adapter.bindings.read() }; } catch { return { ok: false }; }
      }
      if (request.type === 'captcha:get-bindings' || request.type === 'captcha:save-binding' || request.type === 'captcha:remove-binding') {
        if (adapter.bindings === undefined) return { ok: false, reason: 'binding-unavailable' };
        const trusted = canManageDiagnostics(sender);
        try {
          if (request.type === 'captcha:remove-binding') {
            if (!trusted || !isBindingKind(request.kind) || typeof request.scope !== 'string') return { ok: false };
            await adapter.bindings.remove(request.scope, request.kind);
            return { ok: true };
          }
          const ownScope = senderScopeUrl(sender);
          if (request.type === 'captcha:get-bindings') {
            const page = ownScope ?? await currentPage(sender);
            const scope = trusted && typeof request.scope === 'string' ? request.scope : page === undefined ? undefined : bindingScope(page);
            if (scope === undefined) return { ok: false };
            return { ok: true, scope, bindings: (await adapter.bindings.read()).filter((binding) => binding.scope === scope) };
          }
          let binding: CaptchaBinding;
          try { binding = normalizeBinding(request.binding); } catch { return { ok: false, reason: 'invalid-binding' }; }
          if (ownScope === undefined || binding === undefined || binding.scope !== bindingScope(ownScope)) return { ok: false, reason: 'invalid-binding' };
          if (!await adapter.permissions.contains({ origins: [permissionOriginForPage(ownScope)!] })) return { ok: false, reason: 'site-access-not-granted' };
          if (binding.kind === 'slider' && adapter.sliderSolver === undefined) return { ok: false, reason: 'binding-unavailable' };
          await adapter.bindings.save(binding);
          return { ok: true };
        } catch { return { ok: false, reason: 'storage-write-failed' }; }
      }
      if (request.type === 'captcha:get-slider-state') {
        if (!canManageDiagnostics(sender) || adapter.sliderSolver === undefined) return { supported: false, enabled: false, debuggerGranted: false };
        const tab = await adapter.activeTab();
        if (typeof tab?.id !== 'number' || typeof tab.url !== 'string') return { supported: false, enabled: false, debuggerGranted: false };
        try {
          const hostname = hostnameForPage(tab.url);
          const enabled = await adapter.settings?.isSliderEnabled?.(tab.url) ?? false;
          const debuggerGranted = await adapter.permissions.contains({ permissions: ['debugger'] });
          return { supported: true, enabled, debuggerGranted, hostname, activity: sliderActivityFor({ id: tab.id, url: tab.url }) };
        } catch { return { supported: false, enabled: false, debuggerGranted: false }; }
      }
      if (request.type === 'captcha:set-slider-enabled') {
        if (!canManageDiagnostics(sender) || adapter.sliderSolver === undefined || typeof request.enabled !== 'boolean' || typeof request.hostname !== 'string') return { supported: false, enabled: false, debuggerGranted: false, reason: 'invalid-request' };
        const tab = await adapter.activeTab();
        if (typeof tab?.id !== 'number' || typeof tab.url !== 'string') return { supported: false, enabled: false, debuggerGranted: false, reason: 'unsupported' };
        try {
          const hostname = hostnameForPage(tab.url);
          if (normalizeHostname(request.hostname) !== hostname) return { supported: true, enabled: false, debuggerGranted: false, hostname, reason: 'site-changed' };
          const debuggerGranted = await adapter.permissions.contains({ permissions: ['debugger'] });
          if (request.enabled && !debuggerGranted) return { supported: true, enabled: false, debuggerGranted: false, hostname, reason: 'permission-denied' };
          if (adapter.settings?.setSliderEnabled === undefined) throw new Error('Slider settings are unavailable');
          await adapter.settings.setSliderEnabled(hostname, request.enabled);
          if (!request.enabled) adapter.sliderSolver?.cancel?.(tab.id);
          sliderActivities.delete(tab.id);
          return { supported: true, enabled: request.enabled, debuggerGranted, hostname };
        } catch { return { supported: false, enabled: false, debuggerGranted: false, reason: 'invalid-request' }; }
      }
      if (request.type === 'captcha:run-slider' || request.type === 'captcha:run-bound-slider') {
        const boundRequest = request.type === 'captcha:run-bound-slider';
        if ((!boundRequest && !canManageDiagnostics(sender)) || adapter.sliderSolver === undefined) return { state: 'permission-denied', reason: 'untrusted-sender' };
        const tab = await adapter.activeTab();
        if (typeof tab?.id !== 'number' || typeof tab.url !== 'string') return { state: 'unsupported' };
        const pageUrl = tab.url;
        const frame = boundRequest ? senderScopeUrl(sender) : pageUrl;
        const reject = async (state: SliderResultState, reason: string): Promise<SliderRunResult> => {
          adapter.modelStatus.sliderCompleted({ site: hostnameForPage(pageUrl), frameSite: frame, frameId: sender.frameId, trigger: 'manual', phase: 'discovery', state, reason, durationMs: 0 });
          await adapter.modelStatus.flush();
          return { state, reason };
        };
        if (boundRequest && (frame === undefined || sender.tab?.id !== tab.id ||
          !(await adapter.bindings?.read())?.some((binding) => binding.kind === 'slider' && binding.scope === bindingScope(frame)))) return reject('permission-denied', 'untrusted-sender');
        const pageOriginPermission = permissionOriginForPage(frame ?? tab.url);
        if (pageOriginPermission === undefined || !await adapter.permissions.contains({ origins: [pageOriginPermission] })) return reject('permission-denied', 'site-access-not-granted');
        const currentTab = await adapter.activeTab();
        if (currentTab?.id !== tab.id || currentTab.url !== tab.url) return reject('page-inactive', 'page-changed');
        const senderFrame = boundRequest && (sender.frameId ?? 0) !== 0 ? frameSender(sender) : undefined;
        const recentFrame = recentFrameFor(tab.id, tab.url);
        if (senderFrame === undefined && recentFrame === 'ambiguous') return reject('unsupported', 'frame-ambiguous');
        const target = senderFrame ?? (recentFrame === 'ambiguous' ? undefined : recentFrame);
        return runSlider({ id: tab.id, url: tab.url, windowId: tab.windowId, ...(target === undefined ? {} : { frameId: target.frameId, frameUrl: target.frameUrl }) }, 'manual');
      }
      if (request.type === 'captcha:slider-auto-run') {
        const frame = frameSender(sender);
        const page = senderPage(sender);
        if (adapter.sliderSolver === undefined || typeof request.revision !== 'string' || (frame === undefined && (page === undefined || sender.tab?.id === undefined))) return { state: 'permission-denied', reason: 'untrusted-sender' };
        if (frame !== undefined) {
          rememberFrame(frame);
          return runSlider({ id: frame.tabId, url: frame.pageUrl, windowId: frame.windowId, frameId: frame.frameId, frameUrl: frame.frameUrl }, 'automatic', request.revision);
        }
        return runSlider({ id: sender.tab!.id!, url: sender.tab!.url ?? page!, windowId: sender.tab!.windowId }, 'automatic', request.revision);
      }
      if (request.type === 'captcha:get-preferences') {
        const settings = (await adapter.settings?.read()) ?? DEFAULT_SETTINGS;
        return {
          copyOnNoField: settings.copyOnNoField,
          autoFill: settings.autoFill,
          recognitionShortcut: settings.recognitionShortcut,
          accessMode: settings.accessMode,
          interfaceLocale: settings.interfaceLocale,
        };
      }
      if (request.type === 'captcha:reconcile-access') {
        if (sender.tab !== undefined || adapter.siteState.reconcile === undefined) return { reconciled: false };
        await adapter.siteState.reconcile();
        return { reconciled: true };
      }
      if (request.type === 'captcha:set-preferences') {
        const current = (await adapter.settings?.read()) ?? DEFAULT_SETTINGS;
        const { copyOnNoField, autoFill, recognitionShortcut } = current;
        const changesCopy = request.copyOnNoField !== undefined;
        const changesAutoFill = request.autoFill !== undefined;
        const changesShortcut = request.recognitionShortcut !== undefined;
        if ((!changesCopy && !changesAutoFill && !changesShortcut) || (changesCopy && typeof request.copyOnNoField !== 'boolean') || (changesAutoFill && typeof request.autoFill !== 'boolean') || (changesShortcut && !isRecognitionShortcut(request.recognitionShortcut))) {
          return { copyOnNoField, autoFill, recognitionShortcut, reason: 'invalid-request' };
        }
        if (adapter.settings !== undefined && changesCopy) await adapter.settings.setCopyOnNoField(request.copyOnNoField as boolean);
        if (adapter.settings !== undefined && changesAutoFill) await adapter.settings.setAutoFill(request.autoFill as boolean);
        if (adapter.settings !== undefined && changesShortcut) await adapter.settings.setRecognitionShortcut(request.recognitionShortcut as RecognitionShortcut);
        return {
          copyOnNoField: changesCopy ? request.copyOnNoField : copyOnNoField,
          autoFill: changesAutoFill ? request.autoFill : autoFill,
          recognitionShortcut: changesShortcut ? request.recognitionShortcut : recognitionShortcut,
        };
      }
      if (request.type === 'captcha:acquire-image') {
        const page = senderPage(sender);
        if (page === undefined || sender.tab?.id === undefined || sender.tab.windowId === undefined || (sender.frameId ?? 0) !== 0) {
          return { state: 'image_unavailable', reason: 'permission' };
        }
        if (!isImageCaptureArea(request.area)) return { state: 'image_unavailable', reason: 'viewport' };
        return adapter.imageCapture.capture({ id: sender.tab.id, url: page, windowId: sender.tab.windowId }, request.area);
      }
      const open = typeof request.type === 'string' ? pageActions.get(request.type) : undefined;
      if (open) {
        if (senderPage(sender) === undefined || sender.tab?.id === undefined || (sender.frameId ?? 0) !== 0) return { opened: false };
        return { opened: await open(sender.tab.id) ?? false };
      }
      if (request.type === 'captcha:get-image-access-details') {
        if (!canManageDiagnostics(sender) || typeof request.tabId !== 'number') return undefined;
        return adapter.imageAccess?.details(request.tabId);
      }
      if (request.type === 'captcha:complete-image-access') {
        if (!canManageDiagnostics(sender) || typeof request.tabId !== 'number' || typeof request.pageUrl !== 'string' || typeof request.requestId !== 'string' || (request.scope !== 'site' && request.scope !== 'all')) return { granted: false, reason: 'permission' };
        return adapter.imageAccess?.complete({ tabId: request.tabId, pageUrl: request.pageUrl, requestId: request.requestId, scope: request.scope }) ?? { granted: false, reason: 'permission' };
      }
      if (request.type === 'captcha:recognize') {
        const startedAt = performance.now();
        const activity = activitySite(sender);
        const context = activity === undefined ? {} : {
          site: activity.site,
          ...(activity.frameSite === undefined ? {} : { frameSite: activity.frameSite, ...(activity.frameId === undefined ? {} : { frameId: activity.frameId }) }),
        };
        adapter.modelStatus.recognitionStarted(context);
        const inferenceRequest = { type: 'ocr:recognize' as const, requestId: 'runtime-validation', imageRevision: request.revision, imageDataUrl: request.imageDataUrl, modes: request.modes };
        if (!isInferenceRequest(inferenceRequest)) {
          adapter.modelStatus.recognitionFailed('invalid request', performance.now() - startedAt, false, context);
          return recognitionError(undefined);
        }
        try {
          const results = await adapter.inferenceHost.recognize(inferenceRequest.imageDataUrl, inferenceRequest.imageRevision, inferenceRequest.modes);
          const best = [...results].sort((left, right) => right.confidence - left.confidence)[0];
          const confidence = best?.confidence ?? 0;
          adapter.modelStatus.recognitionSucceeded(performance.now() - startedAt, confidence, { ...context, recognizedText: best?.text });
          return results;
        } catch (error) {
          const durationMs = performance.now() - startedAt;
          const modelUnavailable = typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === 'model_unavailable';
          adapter.modelStatus.recognitionFailed(error instanceof Error ? error.message : 'recognition failed', durationMs, modelUnavailable, context);
          return recognitionError(error);
        }
      }
      if (request.type === 'captcha:record-binding') {
        const page = senderScopeUrl(sender) ?? (canManageDiagnostics(sender) ? (await adapter.activeTab())?.url : undefined);
        const diagnostic = parseBindingDiagnostic(request.diagnostic);
        if (page === undefined || !diagnostic) return { recorded: false };
        adapter.modelStatus.bindingRecorded(diagnostic, activitySite(sender)?.site ?? hostnameForPage(page), activitySite(sender));
        return { recorded: await adapter.modelStatus.flush() };
      }
      if (request.type === 'captcha:record-activity') {
        const activity = activitySite(sender);
        if (activity === undefined || !isWorkflowActivity(request.outcome)) return { recorded: false };
        adapter.modelStatus.workflowCompleted({
          outcome: request.outcome,
          ...diagnosticContext(request.diagnostic),
          site: activity.site,
          ...(activity.frameSite === undefined ? {} : { frameSite: activity.frameSite, ...(activity.frameId === undefined ? {} : { frameId: activity.frameId }) }),
        });
        return { recorded: await adapter.modelStatus.flush() };
      }
      if (request.type === 'captcha:clear-diagnostics') {
        if (!canManageDiagnostics(sender)) return { cleared: false };
        adapter.modelStatus.clearLogs();
        return { cleared: await adapter.modelStatus.flush(), snapshot: adapter.modelStatus.snapshot() };
      }
      if (request.type === 'captcha:get-model-status') {
        await adapter.modelStatus.flush();
        return adapter.modelStatus.snapshot();
      }
      if (request.type === 'captcha:retry-model-warmup') {
        void runWarmup(adapter, { force: true })?.catch(() => undefined);
        return adapter.modelStatus.snapshot();
      }
      if (request.type === 'captcha:get-site-state' || request.type === 'captcha:get-status') {
        const page = await currentPage(sender);
        if (page === undefined) return { enabled: false };
        try {
          const settings = await adapter.settings?.read();
          const accessMode = settings?.accessMode ?? 'all';
          const accessGranted = await adapter.permissions.contains({ origins: permissionOriginsForPage({ accessMode }, page) });
          const enabled = accessGranted && await adapter.siteState.isEnabled(page);
          if (enabled) startWarmup();
          return { enabled };
        } catch { return { enabled: false }; }
      }
      if (request.type === 'captcha:set-site-enabled') {
        const page = await currentPage(sender);
        if (page === undefined || typeof request.enabled !== 'boolean') return { enabled: false, reason: 'invalid-request' };
        let expectedHostname: string;
        try {
          if (typeof request.hostname !== 'string') throw new Error('invalid hostname');
          expectedHostname = normalizeHostname(request.hostname);
          if (expectedHostname !== request.hostname) throw new Error('hostname must be normalized');
        } catch { return { enabled: false, reason: 'invalid-request' }; }
        let hostname: string;
        try { hostname = hostnameForPage(page); } catch { return { enabled: false, reason: 'invalid-request' }; }
        if (expectedHostname !== hostname) return { enabled: false, reason: 'site-changed' };
        if (request.enabled) {
          const result = sender.tab === undefined && typeof request.permissionAlreadyGranted === 'boolean'
            ? adapter.siteState.enablePage(page, { permissionAlreadyGranted: request.permissionAlreadyGranted })
            : adapter.siteState.enablePage(page);
          const enabled = await result; startWarmup(); return enabled;
        }
        return adapter.siteState.disablePage(page);
      }
      return undefined;
    },
  };
}
