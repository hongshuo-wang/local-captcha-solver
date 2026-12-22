import { SLIDER_RESULT_STATES, isSliderInputKind, isSliderInterruptCheckpoint, type SliderDiagnosticPhase, type SliderImageSource, type SliderLocalizationMethod, type SliderProvider, type SliderResultState, type SliderRunDiagnostic } from '../slider/types';
import { bindingDiagnosticMessage, parseBindingDiagnostic, type BindingDiagnostic } from '../platform/binding-diagnostics';
import { LOCATOR_TIERS, type LocatorTier } from '../core/candidate-locator';
import { captchaKeyword } from '../core/candidate-scorer';
import { createTranslator, type Translator } from '../platform/i18n';

export type ModelStatus = 'loading' | 'ready' | 'error';
export type DiagnosticTrigger = 'automatic' | 'manual' | 'explicit' | 'context';
export type DiagnosticFieldMatch = 'unique' | 'ambiguous' | 'none';

export interface DiagnosticContext extends SliderRunDiagnostic {
  readonly binding?: BindingDiagnostic;
  readonly site?: string;
  readonly trigger?: DiagnosticTrigger;
  readonly candidateId?: string;
  readonly width?: number;
  readonly height?: number;
  readonly source?: string;
  readonly sourceHost?: string;
  readonly score?: number;
  /** Evidence tier the locator reported, so a skip says which proof was missing. */
  readonly tier?: LocatorTier;
  readonly attrMatch?: string;
  readonly attrText?: string;
  readonly nearbyMatch?: string;
  readonly scoreReasons?: string;
  readonly inForm?: boolean;
  readonly nearShortInput?: boolean;
  readonly recognizedText?: string;
  readonly fillValue?: string;
  readonly confidence?: number;
  readonly match?: DiagnosticFieldMatch;
  readonly sliderState?: SliderResultState;
  readonly reason?: string;
  readonly error?: string;
}

export const MODEL_LOG_KINDS = ['warmup', 'recognition', 'workflow', 'slider', 'binding'] as const;
export type ModelLogKind = typeof MODEL_LOG_KINDS[number];

export function isModelLogKind(value: unknown): value is ModelLogKind {
  return MODEL_LOG_KINDS.some((kind) => kind === value);
}

export interface ModelLog extends DiagnosticContext {
  readonly at: number;
  readonly kind: ModelLogKind;
  readonly outcome: 'started' | 'success' | 'failure' | 'skipped';
  readonly message: string;
  readonly durationMs?: number;
}

export type WorkflowActivityOutcome = 'filled' | 'confirmation' | 'copied' | 'no_field' | 'failed' | 'skipped';
// Version 1 logs distinguish successful workflow actions only by their persisted message.
const logText = createTranslator('zh_CN');
const workflowKeys = {
  filled: 'workflowFilled', confirmation: 'workflowConfirmation', copied: 'workflowCopied',
  no_field: 'workflowNoField', failed: 'workflowFailed', skipped: 'workflowSkipped',
} as const satisfies Record<WorkflowActivityOutcome, Parameters<Translator>[0]>;

export function workflowMessageKey(log: ModelLog) {
  if (log.kind !== 'workflow') return undefined;
  return Object.values(workflowKeys).find((key) => logText(key) === log.message);
}
export interface WorkflowActivity extends DiagnosticContext { readonly outcome: WorkflowActivityOutcome }
export interface SliderDiagnosticActivity extends SliderRunDiagnostic {
  readonly site?: string;
  readonly trigger: 'manual' | 'automatic';
  readonly state: SliderResultState;
  readonly confidence?: number;
  readonly reason?: string;
  readonly durationMs: number;
}

export interface ModelStatusSnapshot {
  readonly status: ModelStatus;
  readonly progress: 0 | 50 | 100;
  readonly message: string;
  /** When the current warmup began, so a cold-start measurement needs no log entry. */
  readonly warmupStartedAt?: number;
  readonly lastReadyAt?: number;
  readonly lastError?: string;
  readonly logs: readonly ModelLog[];
  readonly diagnosticStorage?: 'pending' | 'ready' | 'error';
}

function isModelLog(log: unknown): log is ModelLog {
  return typeof log === 'object' && log !== null &&
    'at' in log && Number.isFinite(log.at) && 'kind' in log && isModelLogKind(log.kind) &&
    'outcome' in log && (log.outcome === 'started' || log.outcome === 'success' || log.outcome === 'failure' || log.outcome === 'skipped') &&
    'message' in log && typeof log.message === 'string' &&
    (!('durationMs' in log) || log.durationMs === undefined || Number.isFinite(log.durationMs)) &&
    (!('binding' in log) || log.binding === undefined || parseBindingDiagnostic(log.binding) !== undefined);
}

export function isModelStatusSnapshot(snapshot: unknown): snapshot is ModelStatusSnapshot {
  if (typeof snapshot !== 'object' || snapshot === null || !('status' in snapshot) || !('progress' in snapshot)) return false;
  const validStateProgress = snapshot.status === 'ready' ? snapshot.progress === 100
    : snapshot.status === 'error' ? snapshot.progress === 0
      : snapshot.status === 'loading' && (snapshot.progress === 0 || snapshot.progress === 50);
  return validStateProgress && 'message' in snapshot && typeof snapshot.message === 'string' &&
    'logs' in snapshot && Array.isArray(snapshot.logs) && snapshot.logs.every(isModelLog);
}

export interface ModelLogPersistence {
  read(): Promise<unknown>;
  write(value: { version: 1; logs: readonly ModelLog[] }): Promise<void>;
}

export interface ModelStatusStore {
  snapshot(): ModelStatusSnapshot;
  subscribe(listener: (snapshot: ModelStatusSnapshot) => void): () => void;
  hydrate(): Promise<void>;
  flush(): Promise<boolean>;
  clearLogs(): void;
  /** Loading progress lives in `status` and `lastReadyAt`; only a failed warmup is worth a log entry. */
  beginWarmup(): void;
  warmupReady(): void;
  warmupFailed(message: string): void;  recognitionStarted(context?: DiagnosticContext): void;
  recognitionSucceeded(durationMs: number, confidence: number, context?: DiagnosticContext): void;
  recognitionFailed(message: string, durationMs: number, modelUnavailable: boolean, context?: DiagnosticContext): void;
  workflowCompleted(activity: WorkflowActivityOutcome | WorkflowActivity): void;
  sliderCompleted(activity: SliderDiagnosticActivity): void;
  bindingRecorded(activity: BindingDiagnostic, site?: string, context?: DiagnosticContext): void;
}

type Listener = (snapshot: ModelStatusSnapshot) => void;

export const MODEL_LOGS_STORAGE_KEY = 'captcha-diagnostic-logs';
export const MAX_DIAGNOSTIC_LOGS = 50;
const MAX_TEXT_LENGTH = 500;
const LOADING_MESSAGE = '正在加载本地识别模型';
const READY_MESSAGE = '本地识别模型已就绪';
const MODEL_ERROR_MESSAGE = '本地识别模型不可用';

function normalizedText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length === 0 ? undefined : cleaned.slice(0, maxLength);
}

function cleanText(value: unknown, maxLength = MAX_TEXT_LENGTH): string | undefined {
  const text = normalizedText(value, maxLength);
  if (!text || /(?:[a-z]+:\/\/|\b(?:data|blob):|[?&][\w.-]+=|\b(?:authorization|cookie|password|token|access_token|api[_-]?key)\s*[:=]|\bbearer\s+)/i.test(text)) return undefined;
  return text;
}

function finiteNumber(value: unknown, minimum: number, maximum: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum ? value : undefined;
}

function cleanSource(value: unknown): string | undefined {
  const source = normalizedText(value, 120);
  if (source === undefined) return undefined;
  if (/^data:/i.test(source)) return '内嵌图片';
  if (/^blob:/i.test(source)) return '临时图片';
  const withoutParameters = source.split(/[?#]/, 1)[0] ?? '';
  try {
    const pathname = new URL(withoutParameters).pathname;
    return cleanText(pathname.split('/').filter(Boolean).at(-1) ?? pathname, 120);
  } catch { return cleanText(withoutParameters, 120); }
}

function cleanSite(value: unknown): string | undefined {
  const site = normalizedText(value, 120);
  if (site === undefined) return undefined;
  try { return cleanText(new URL(site).hostname, 120); } catch {
    return cleanText(site.split(/[/?#]/, 1)[0], 120);
  }
}

function sanitizeContext(context: DiagnosticContext = {}): DiagnosticContext {
  const binding = parseBindingDiagnostic(context.binding);
  const trigger = context.trigger === 'automatic' || context.trigger === 'manual' || context.trigger === 'explicit' || context.trigger === 'context' ? context.trigger : undefined;
  const match = context.match === 'unique' || context.match === 'ambiguous' || context.match === 'none' ? context.match : undefined;
  const provider: SliderProvider | undefined = context.provider === 'aliyun' || context.provider === 'bytedance' || context.provider === 'geetest' || context.provider === 'geetest-v4' || context.provider === 'generic' ? context.provider : undefined;
  const imageSource: SliderImageSource | undefined = context.imageSource === 'paired-background' || context.imageSource === 'background' || context.imageSource === 'viewport' ? context.imageSource : undefined;
  const localizationMethod: SliderLocalizationMethod | undefined = context.localizationMethod === 'reference-difference' || context.localizationMethod === 'texture' || context.localizationMethod === 'shape' || context.localizationMethod === 'geometry' || context.localizationMethod === 'edge-perimeter' ? context.localizationMethod : undefined;
  const phase: SliderDiagnosticPhase | undefined = context.phase === 'discovery' || context.phase === 'activation' || context.phase === 'localization' || context.phase === 'execution' || context.phase === 'outcome' ? context.phase : undefined;
  const interruptedAt = isSliderInterruptCheckpoint(context.interruptedAt) ? context.interruptedAt : undefined;
  const interruptedBy = isSliderInputKind(context.interruptedBy) ? context.interruptedBy : undefined;
  const interruptedMsAgo = finiteNumber(context.interruptedMsAgo, 0, 3_600_000);
  const sliderState = context.sliderState !== undefined && SLIDER_RESULT_STATES.includes(context.sliderState) ? context.sliderState : undefined;
  const coordinate = (value: unknown) => finiteNumber(value, -10_000, 10_000);
  const dimension = (value: unknown) => finiteNumber(value, 0, 10_000);
  const scale = (value: unknown) => finiteNumber(value, 0.01, 100);
  const site = cleanSite(context.site);
  const candidateId = cleanText(context.candidateId, 80);
  const attemptId = cleanText(context.attemptId, 40);
  const challengeId = cleanText(context.challengeId, 40);
  const frameSite = cleanSite(context.frameSite);
  const frameId = finiteNumber(context.frameId, 0, 100_000);
  const width = dimension(context.width);
  const height = dimension(context.height);
  const source = cleanSource(context.source);
  const sourceHost = cleanSite(context.sourceHost);
  const score = finiteNumber(context.score, 0, 100);
  const tier = context.tier === 'none' || LOCATOR_TIERS.includes(context.tier as (typeof LOCATOR_TIERS)[number]) ? context.tier : undefined;
  const attrMatch = captchaKeyword(normalizedText(context.attrMatch, 60) ?? '');
  const nearbyMatch = captchaKeyword(normalizedText(context.nearbyMatch, 120) ?? '');
  const scoreReasons = cleanText(context.scoreReasons, 200);
  const recognizedText = cleanText(context.recognizedText, 160);
  const fillValue = cleanText(context.fillValue, 160);
  const confidence = finiteNumber(context.confidence, 0, 1);
  const reason = cleanText(context.reason, 120);
  const error = cleanText(context.error);
  const outcomeSequence = cleanText(context.outcomeSequence, 120);
  const outcomeText = cleanText(context.outcomeText, 400);
  const pressedTarget = cleanText(context.pressedTarget, 160);
  const pressTargetEvent = cleanText(context.pressTargetEvent, 160);
  return {
    ...(binding === undefined ? {} : { binding }),
    ...(site === undefined ? {} : { site }),
    ...(trigger === undefined ? {} : { trigger }),
    ...(candidateId === undefined ? {} : { candidateId }),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(source === undefined ? {} : { source }),
    ...(sourceHost === undefined ? {} : { sourceHost }),
    ...(score === undefined ? {} : { score }),
    ...(tier === undefined ? {} : { tier }),
    ...(attrMatch === undefined ? {} : { attrMatch }),
    ...(nearbyMatch === undefined ? {} : { nearbyMatch }),
    ...(scoreReasons === undefined ? {} : { scoreReasons }),
    ...(context.inForm === true ? { inForm: true } : {}),
    ...(context.nearShortInput === true ? { nearShortInput: true } : {}),
    ...(recognizedText === undefined ? {} : { recognizedText }),
    ...(fillValue === undefined ? {} : { fillValue }),
    ...(confidence === undefined ? {} : { confidence }),
    ...(match === undefined ? {} : { match }),
    ...(provider === undefined ? {} : { provider }),
    ...(attemptId === undefined ? {} : { attemptId }),
    ...(challengeId === undefined ? {} : { challengeId }),
    ...(frameSite === undefined ? {} : { frameSite }),
    ...(frameId === undefined ? {} : { frameId }),
    ...(phase === undefined ? {} : { phase }),
    ...(imageSource === undefined ? {} : { imageSource }),
    ...(localizationMethod === undefined ? {} : { localizationMethod }),
    ...(finiteNumber(context.localizationScore, -1_000_000, 1_000_000) === undefined ? {} : { localizationScore: finiteNumber(context.localizationScore, -1_000_000, 1_000_000) }),
    ...(finiteNumber(context.confidenceThreshold, 0, 1) === undefined ? {} : { confidenceThreshold: finiteNumber(context.confidenceThreshold, 0, 1) }),
    ...(context.alternativeImageSource !== 'paired-background' && context.alternativeImageSource !== 'background' && context.alternativeImageSource !== 'viewport' ? {} : { alternativeImageSource: context.alternativeImageSource }),
    ...(finiteNumber(context.alternativeConfidence, 0, 1) === undefined ? {} : { alternativeConfidence: finiteNumber(context.alternativeConfidence, 0, 1) }),
    ...(sliderState === undefined ? {} : { sliderState }),
    ...(coordinate(context.gapX) === undefined ? {} : { gapX: coordinate(context.gapX) }),
    ...(coordinate(context.gapY) === undefined ? {} : { gapY: coordinate(context.gapY) }),
    ...(pressedTarget === undefined ? {} : { pressedTarget }),
    ...(pressTargetEvent === undefined ? {} : { pressTargetEvent }),
    ...(coordinate(context.pressDeltaX) === undefined ? {} : { pressDeltaX: coordinate(context.pressDeltaX) }),
    ...(coordinate(context.pressDeltaY) === undefined ? {} : { pressDeltaY: coordinate(context.pressDeltaY) }),
    ...(coordinate(context.midPieceOffsetX) === undefined ? {} : { midPieceOffsetX: coordinate(context.midPieceOffsetX) }),
    ...(coordinate(context.midHandleX) === undefined ? {} : { midHandleX: coordinate(context.midHandleX) }),
    ...(coordinate(context.actualHandleX) === undefined ? {} : { actualHandleX: coordinate(context.actualHandleX) }),
    ...(coordinate(context.handleMovedX) === undefined ? {} : { handleMovedX: coordinate(context.handleMovedX) }),
    ...(coordinate(context.pieceOffsetX) === undefined ? {} : { pieceOffsetX: coordinate(context.pieceOffsetX) }),
    ...(coordinate(context.pieceOffsetY) === undefined ? {} : { pieceOffsetY: coordinate(context.pieceOffsetY) }),
    ...(coordinate(context.desiredPieceOffsetX) === undefined ? {} : { desiredPieceOffsetX: coordinate(context.desiredPieceOffsetX) }),
    ...(coordinate(context.actualPieceOffsetX) === undefined ? {} : { actualPieceOffsetX: coordinate(context.actualPieceOffsetX) }),
    ...(coordinate(context.pieceErrorX) === undefined ? {} : { pieceErrorX: coordinate(context.pieceErrorX) }),
    ...(coordinate(context.correctionX) === undefined ? {} : { correctionX: coordinate(context.correctionX) }),
    ...(dimension(context.imageWidth) === undefined ? {} : { imageWidth: dimension(context.imageWidth) }),
    ...(dimension(context.imageHeight) === undefined ? {} : { imageHeight: dimension(context.imageHeight) }),
    ...(dimension(context.trackWidth) === undefined ? {} : { trackWidth: dimension(context.trackWidth) }),
    ...(dimension(context.handleWidth) === undefined ? {} : { handleWidth: dimension(context.handleWidth) }),
    ...(scale(context.scaleX) === undefined ? {} : { scaleX: scale(context.scaleX) }),
    ...(scale(context.scaleY) === undefined ? {} : { scaleY: scale(context.scaleY) }),
    ...(coordinate(context.startX) === undefined ? {} : { startX: coordinate(context.startX) }),
    ...(coordinate(context.requestedEndX) === undefined ? {} : { requestedEndX: coordinate(context.requestedEndX) }),
    ...(coordinate(context.endX) === undefined ? {} : { endX: coordinate(context.endX) }),
    ...(coordinate(context.releaseX) === undefined ? {} : { releaseX: coordinate(context.releaseX) }),
    ...(coordinate(context.plannedDragX) === undefined ? {} : { plannedDragX: coordinate(context.plannedDragX) }),
    ...(coordinate(context.finalDragX) === undefined ? {} : { finalDragX: coordinate(context.finalDragX) }),
    ...(outcomeSequence === undefined ? {} : { outcomeSequence }),
    ...(outcomeText === undefined ? {} : { outcomeText }),
    ...(interruptedAt === undefined ? {} : { interruptedAt }),
    ...(interruptedBy === undefined ? {} : { interruptedBy }),
    ...(interruptedMsAgo === undefined ? {} : { interruptedMsAgo }),
    ...(reason === undefined ? {} : { reason }),
    ...(error === undefined ? {} : { error }),
  };
}

function parseLog(value: unknown): ModelLog | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const candidate = value as Partial<ModelLog>;
  const kind = candidate.kind === 'warmup' || candidate.kind === 'recognition' || candidate.kind === 'workflow' || candidate.kind === 'slider' || candidate.kind === 'binding' ? candidate.kind : undefined;
  const outcome = candidate.outcome === 'started' || candidate.outcome === 'success' || candidate.outcome === 'failure' || candidate.outcome === 'skipped' ? candidate.outcome : undefined;
  const at = finiteNumber(candidate.at, 0, Number.MAX_SAFE_INTEGER);
  const binding = parseBindingDiagnostic(candidate.binding);
  if (kind === 'binding' && !binding) return undefined;
  const message = kind === 'binding' ? bindingDiagnosticMessage(binding!) : cleanText(candidate.message, 160);
  if (kind === undefined || outcome === undefined || at === undefined || message === undefined) return undefined;
  const durationMs = finiteNumber(candidate.durationMs, 0, 3_600_000);
  return {
    at,
    kind,
    outcome,
    message,
    ...(durationMs === undefined ? {} : { durationMs }),
    ...sanitizeContext(kind === 'binding' ? { binding, site: candidate.site, frameSite: candidate.frameSite, frameId: candidate.frameId } : candidate),
  };
}

function parsePersistedLogs(value: unknown): ModelLog[] {
  if (typeof value !== 'object' || value === null || (value as { version?: unknown }).version !== 1) return [];
  const stored = (value as { logs?: unknown }).logs;
  if (!Array.isArray(stored)) return [];
  return stored.map(parseLog).filter((log): log is ModelLog => log !== undefined).slice(-MAX_DIAGNOSTIC_LOGS);
}

export function createModelStatusStore(now: () => number = Date.now, persistence?: ModelLogPersistence): ModelStatusStore {
  let state: Omit<ModelStatusSnapshot, 'logs'> = {
    status: 'loading',
    progress: 0,
    message: LOADING_MESSAGE,
  };
  let logs: ModelLog[] = [];
  let hydration: Promise<void> | undefined;
  let persistenceQueue: Promise<void> = Promise.resolve();
  let clearedBeforeHydration = false;
  let readFailed = false;
  let diagnosticStorage: ModelStatusSnapshot['diagnosticStorage'] = persistence ? 'pending' : 'ready';
  const listeners = new Set<Listener>();

  function snapshot(): ModelStatusSnapshot {
    const snapshotLogs = Object.freeze(logs.map((log) => Object.freeze({ ...log,
      ...(log.binding ? { binding: Object.freeze({ ...log.binding, ...(log.binding.attributes ? { attributes: Object.freeze([...log.binding.attributes]) } : {}) }) } : {}),
    })));
    return Object.freeze({ ...state, diagnosticStorage, logs: snapshotLogs });
  }

  function notify(): void {
    const current = snapshot();
    for (const listener of listeners) listener(current);
  }

  function hydrate(): Promise<void> {
    if (hydration !== undefined) return hydration;
    hydration = persistence === undefined ? Promise.resolve() : persistence.read().then((value) => {
      if (!clearedBeforeHydration) logs = [...parsePersistedLogs(value), ...logs].slice(-MAX_DIAGNOSTIC_LOGS);
      diagnosticStorage = 'ready';
      notify();
    }).catch(() => { readFailed = true; diagnosticStorage = 'error'; notify(); });
    return hydration;
  }

  function persist(): void {
    if (persistence === undefined) return;
    const restored = hydrate();
    diagnosticStorage = 'pending';
    persistenceQueue = persistenceQueue.then(async () => {
      await restored;
      if (readFailed) { diagnosticStorage = 'error'; notify(); return; }
      const value = { version: 1 as const, logs: logs.map((log) => ({ ...log })) };
      try {
        try { await persistence.write(value); } catch { await persistence.write(value); }
        diagnosticStorage = 'ready';
      } catch { diagnosticStorage = 'error'; }
      notify();
    });
  }

  function publish(log: ModelLog): void {
    logs = [...logs, log].slice(-MAX_DIAGNOSTIC_LOGS);
    persist();
    notify();
  }

  function record(kind: ModelLog['kind'], outcome: ModelLog['outcome'], message: string, durationMs?: number, context?: DiagnosticContext): void {
    publish({
      at: now(),
      kind,
      outcome,
      message,
      ...(durationMs === undefined ? {} : { durationMs }),
      ...sanitizeContext(context),
    });
  }

  return {
    snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    hydrate,

    async flush() {
      await hydrate();
      let pending: Promise<void>;
      do { pending = persistenceQueue; await pending; } while (pending !== persistenceQueue);
      return diagnosticStorage === 'ready';
    },

    clearLogs() {
      clearedBeforeHydration = true;
      logs = [];
      persist();
      notify();
    },

    beginWarmup() {
      state = { ...state, status: 'loading', progress: 50, message: LOADING_MESSAGE, warmupStartedAt: now() };
      notify();
    },

    warmupReady() {
      state = { ...state, status: 'ready', progress: 100, message: READY_MESSAGE, lastReadyAt: now() };
      notify();
    },

    warmupFailed(message) {
      const error = cleanText(message) ?? '模型初始化失败';
      state = { status: 'error', progress: 0, message: MODEL_ERROR_MESSAGE, lastError: error };
      record('warmup', 'failure', '本地识别模型加载失败，可重试', undefined, { error });
    },

    recognitionStarted(context) {
      record('recognition', 'started', '已开始本地识别', undefined, context);
    },

    recognitionSucceeded(durationMs, confidence, context) {
      record('recognition', 'success', '本地识别完成', durationMs, { ...context, confidence });
    },

    recognitionFailed(message, durationMs, modelUnavailable, context) {
      const error = cleanText(message) ?? '识别失败';
      const userMessage = modelUnavailable ? MODEL_ERROR_MESSAGE : '未能识别该验证码';
      if (modelUnavailable) state = { status: 'error', progress: 0, message: MODEL_ERROR_MESSAGE, lastError: error };
      record('recognition', 'failure', userMessage, durationMs, { ...context, error });
    },

    workflowCompleted(activity) {
      const entry: WorkflowActivity = typeof activity === 'string' ? { outcome: activity } : activity;
      const outcome = entry.outcome === 'failed' ? 'failure' : entry.outcome === 'skipped' ? 'skipped' : 'success';
      record('workflow', outcome, logText(workflowKeys[entry.outcome]), undefined, entry);
    },

    bindingRecorded(activity, site, context) {
      const binding = parseBindingDiagnostic(activity);
      if (!binding) return;
      const outcome = binding.event === 'rejected' || binding.event === 'failed' ? 'failure'
        : binding.event === 'cancelled' ? 'skipped' : binding.event === 'started' ? 'started' : 'success';
      record('binding', outcome, bindingDiagnosticMessage(binding), undefined, { ...context, site, binding });
    },

    sliderCompleted(activity) {
      const messages: Record<SliderResultState, string> = {
        success: '滑块验证已通过',
        'not-found': '当前页面未找到唯一滑块',
        unsupported: '当前滑块暂不支持',
        'low-confidence': '滑块定位置信度不足',
        'permission-denied': '滑块处理权限不足',
        'policy-blocked': '按设置跳过了自动点击',
        'page-inactive': '页面未处于可处理状态',
        'user-active': '检测到用户正在操作滑块',
        failed: '滑块验证未通过',
        uncertain: '无法确认滑块验证结果',
      };
      const skipped = activity.state === 'not-found' || activity.state === 'unsupported' || activity.state === 'permission-denied' || activity.state === 'policy-blocked' || activity.state === 'page-inactive' || activity.state === 'user-active';
      const outcome = activity.state === 'success' ? 'success' : skipped ? 'skipped' : 'failure';
      record('slider', outcome, messages[activity.state], activity.durationMs, { ...activity, sliderState: activity.state });
    },
  };
}
