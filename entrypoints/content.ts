import { acquireImage } from '../src/content/image-source';
import type { ImageCaptureResult } from '../src/core/image-capture';
import { imageRevision, imageSourceHost, imageSourceSummary, isVisible, snapshotForImage, snapshotImages } from '../src/content/dom-snapshot';
import { observeCaptchaImages } from '../src/content/observer';
import { clearSliderStatus, clearSliderUserActivityStatus, clearWorkflowStatus, setStatusUiLocale, showRecognizing, showSliderStatus, showWorkflowStatus, type CopyOutcome, type StatusAction } from '../src/content/status-ui';
import { createCaptchaWorkflow } from '../src/content/workflow';
import { fieldAction, showFilledStatus } from '../src/content/field-actions';
import { copyText } from '../src/content/clipboard';
import { scoreCaptchaCandidate } from '../src/core/candidate-scorer';
import { evaluateLocation, locatePage } from '../src/core/candidate-locator';
import { AUTO_FILL_CONFIDENCE_DEFAULT } from '../src/core/confidence-policy';
import { RECOGNITION_MODES, type OcrResult, type RecognitionMode, type WorkflowResult } from '../src/core/types';
import { createRuntimeMessageListener, sendRuntimeMessage, type RuntimeMessageListener } from '../src/platform/runtime-messaging';
import { autoFillConfidenceFromSettings, autoFillFromSettings, copyOnNoFieldFromSettings, directFillFromSettings, interfaceLocaleFromSettings, recognitionModesFromSettings, recognitionShortcutFromSettings, sliderActivationFromSettings, sliderEnabledFromSettings, SETTINGS_STORAGE_KEY, type RecognitionShortcut, type SliderActivationState } from '../src/platform/settings-store';
import { pageStatusText as CONTENT_TEXT, resolveUiLocale } from '../src/platform/i18n';
import { discoverSliderChallenge, observeSliderOutcome, sliderActivationAllowed, sliderDiscoveryKey, sliderOutcomeText, visibleSliderInteractionTarget } from '../src/slider/challenge-discovery';
import { SLIDER_RESULT_STATES, isSliderInputKind, type SliderInputKind, type SliderResultState, type SliderRunResult } from '../src/slider/types';
import { BINDINGS_STORAGE_KEY, bindingScope } from '../src/platform/binding-store';
import { resolveBindingElement, resolveSliderBinding, resolveTextBinding } from '../src/content/binding-targets';
import { createPageBindings, type BindingSource } from '../src/content/page-bindings';

type Runtime = {
  sendMessage(message: unknown): Promise<unknown>;
  onMessage: { addListener(listener: RuntimeMessageListener): void };
  settings?: { read(): Promise<unknown>; subscribe(listener: (settings: unknown) => void): () => void };
  bindings?: BindingSource;
  uiLanguage?: string;
};
function isOcrResults(value: unknown): value is readonly OcrResult[] {
  return Array.isArray(value) && value.every((item) => item && typeof item === 'object'
    && typeof (item as OcrResult).text === 'string'
    && typeof (item as OcrResult).confidence === 'number'
    && typeof (item as OcrResult).mode === 'string'
    && ((item as OcrResult).weakest === undefined || typeof (item as OcrResult).weakest === 'number'));
}
function isRecognitionError(value: unknown): value is { type: 'captcha:recognition-error'; code: 'model_unavailable' | 'recognition_failed' } { return typeof value === 'object' && value !== null && (value as { type?: unknown }).type === 'captcha:recognition-error' && ((value as { code?: unknown }).code === 'model_unavailable' || (value as { code?: unknown }).code === 'recognition_failed'); }
function isSiteState(value: unknown): value is { enabled: boolean } { return typeof value === 'object' && value !== null && typeof (value as { enabled?: unknown }).enabled === 'boolean'; }
function isSliderRunResult(value: unknown): value is SliderRunResult { return typeof value === 'object' && value !== null && SLIDER_RESULT_STATES.includes((value as { state?: unknown }).state as SliderResultState); }
const SLIDER_USER_INPUT_COOLDOWN_MS = 1200;
/** An announced automation press is trusted for this long, and within this radius of the declared point (frame coordinates). */
const AUTOMATION_PRESS_ARM_MS = 1500;
const AUTOMATION_PRESS_RADIUS_PX = 24;
const CAPTCHA_FRAME_URL_PATTERN = /captcha|verify|verification|challenge|security/i;
function isCaptchaFrameUrl(value: string): boolean { return CAPTCHA_FRAME_URL_PATTERN.test(value); }
/** Short `tag.class` chain of an element, so a press that misses the handle is visible in the log. */
function elementLabel(element: Element | null): string | undefined {
  if (element === null) return undefined;
  const parts: string[] = [];
  for (let depth = 0; depth < 4 && element !== null; depth += 1, element = element.parentElement) {
    const classes = [...element.classList].slice(0, 2).join('.');
    parts.unshift(classes === '' ? element.tagName.toLowerCase() : `${element.tagName.toLowerCase()}.${classes}`);
  }
  return parts.join('>');
}
function pressTargetLabel(point: { x: number; y: number }): string | undefined {
  return elementLabel(document.elementFromPoint(point.x, point.y));
}
function isMessageRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}
type SettledSliderChallenge = { keys: readonly string[]; state: 'success' | 'rejected'; observedAbsent: boolean };
/** Input the automation sent while armed, as this frame received it. */
type SliderInputRecord = { type: 'pointermove' | 'pointerdown'; x: number; y: number; target: string | undefined };
/** Everything the slider loop owns. One object so a reset cannot leave a field behind. */
type SliderState = {
  /** Settings-derived: whether automatic slider handling runs in this frame. */
  automaticEnabled: boolean;
  /** Bumped when the loop restarts, so pending scans and runs go stale. Never cleared by a reset. */
  generation: number;
  lastUserInputAt: number;
  lastUserInputKind: SliderInputKind | undefined;
  lastAttempt: string | undefined;
  observedCandidate: string | undefined;
  lastDiscoveryDiagnostic: string | undefined;
  runGeneration: number | undefined;
  settled: SettledSliderChallenge | undefined;
  automationPressArmedUntil: number;
  automationPressPoint: { x: number; y: number } | undefined;
  automationInput: SliderInputRecord | undefined;
  userActivityTimer: ReturnType<typeof setTimeout> | undefined;
  retryAfterUserActivity: boolean;
  interruptedByUser: boolean;
  observer: MutationObserver | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
};
function createSliderState(): SliderState {
  return {
    automaticEnabled: false, generation: 0, lastUserInputAt: 0, lastUserInputKind: undefined, lastAttempt: undefined, observedCandidate: undefined,
    lastDiscoveryDiagnostic: undefined, runGeneration: undefined, settled: undefined, automationPressArmedUntil: 0, automationPressPoint: undefined, automationInput: undefined,
    userActivityTimer: undefined, retryAfterUserActivity: false, interruptedByUser: false, observer: undefined, timer: undefined,
  };
}
function openedPage(response: unknown): boolean {
  return typeof response === 'object' && response !== null && 'opened' in response && response.opened === true;
}
function matchesShortcut(event: MouseEvent, shortcut: RecognitionShortcut): boolean {
  if (shortcut === 'middle') return event.button === 1;
  if (event.button !== 0) return false;
  if (shortcut === 'ctrl-click') return event.ctrlKey || event.metaKey;
  if (shortcut === 'alt-click') return event.altKey;
  return event.shiftKey;
}
export function createRuntimeContent(port: Runtime) {
  // Every call site below attaches `.catch` to the result, so the port is normalised once here: a
  // messaging port that answers synchronously must not turn a failed record into a thrown error.
  const runtime: Runtime = { ...port, sendMessage: (message: unknown) => Promise.resolve(port.sendMessage(message)) };
  const topFrame = window === window.top;
  const frameHasFocus = (): boolean => topFrame ? document.hasFocus() : document.visibilityState === 'visible';
  const sliderElements = () => {
    const binding = bindings.slider;
    return binding ? resolveSliderBinding(binding) ?? null : undefined;
  };
  const discoverSlider = () => discoverSliderChallenge(document, sliderElements());
  const sliderNotice = (result: SliderRunResult | { state: 'running' }, automatic = true) => showSliderStatus(result, {
    targets: sliderElements() ?? undefined, automatic,
    openSettings: topFrame ? async () => openedPage(await runtime.sendMessage({ type: 'captcha:open-slider-settings' })) : undefined,
  });
  let autoFillEnabled = true;
  let directFillEnabled = false;
  let autoFillConfidence = AUTO_FILL_CONFIDENCE_DEFAULT;
  let recognitionModes: readonly RecognitionMode[] = RECOGNITION_MODES;
  let imageAccess: { requestId: string; image: HTMLImageElement; revision: string; imageOrigin: string } | undefined;
  let imageAccessPrompted = false;
  let uiLocale = resolveUiLocale('system', runtime.uiLanguage ?? 'zh-CN');
  const sliderState = createSliderState();
  /** Drops challenge tracking so the next scan evaluates the page from scratch. */
  const resetSliderChallenge = (): void => {
    sliderState.lastAttempt = undefined;
    sliderState.observedCandidate = undefined;
    sliderState.settled = undefined;
  };
  /** Stops the slider loop and clears every field it owns. The next enable starts clean. */
  const stopSlider = (): void => {
    sliderState.automaticEnabled = false;
    sliderState.observer?.disconnect();
    sliderState.observer = undefined;
    if (sliderState.timer !== undefined) clearTimeout(sliderState.timer);
    sliderState.timer = undefined;
    if (sliderState.userActivityTimer !== undefined) clearTimeout(sliderState.userActivityTimer);
    sliderState.userActivityTimer = undefined;
    sliderState.runGeneration = undefined;
    sliderState.retryAfterUserActivity = false;
    sliderState.interruptedByUser = false;
    sliderState.automationPressArmedUntil = 0;
    sliderState.automationPressPoint = undefined;
    sliderState.automationInput = undefined;
    sliderState.lastDiscoveryDiagnostic = undefined;
    resetSliderChallenge();
    clearSliderStatus();
  };
  let text = CONTENT_TEXT[uiLocale];
  setStatusUiLocale(uiLocale);
  const workflow = createCaptchaWorkflow({
    acquire: (image) => acquireImage(image, { capture: async (area) => runtime.sendMessage({ type: 'captcha:acquire-image', area }) as Promise<ImageCaptureResult> }),
    recognize: async (imageDataUrl, revision, modes) => {
      const response = await runtime.sendMessage({ type: 'captcha:recognize', imageDataUrl, revision, modes });
      if (isRecognitionError(response)) throw Object.assign(new Error(response.code), { code: response.code });
      if (!isOcrResults(response)) throw new Error('Invalid OCR response');
      return response;
    },
    recognitionModes: () => recognitionModes,
    autoFillEnabled: () => autoFillEnabled,
    directFillEnabled: () => directFillEnabled,
    autoFillConfidence: () => autoFillConfidence,
    boundField: (image) => {
      const binding = bindings.text;
      if (!binding || resolveBindingElement(binding.image) !== image) return undefined;
      return resolveTextBinding(binding)?.field ?? null;
    },
  });
  let automaticEnabled = false;
  // Recognition lifecycle revision: bumping it cancels status and fills from a previous run.
  let lifecycleGeneration = 0;
  const statusTokens = new WeakMap<HTMLImageElement, symbol>();
  let dismissedRevisions = new WeakMap<HTMLImageElement, string>();
  const cancelAll = () => {
    lifecycleGeneration += 1;
    workflow.cancelAll?.();
    clearWorkflowStatus();
  };
  const onNavigation = (event: NavigationCurrentEntryChangeEvent) => {
    if (event.from.url === location.href) return;
    cancelAll();
    bindings.cancelPendingStart();
    dismissedRevisions = new WeakMap();
    imageAccess = undefined;
  };
  const copyNoFieldResult = async (result: WorkflowResult, isCurrent: () => boolean): Promise<CopyOutcome | undefined> => {
    if (result.state !== 'no_field' || !result.safeToCopy) return undefined;
    // Copying replaces whatever the user had on the clipboard, so it earns the same confidence bar as
    // writing a field. A weak reading stays on screen with an explicit copy button.
    if (result.confidence === undefined || result.confidence < autoFillConfidence) return undefined;
    let copyEnabled = false;
    try {
      const preference = await runtime.sendMessage({ type: 'captcha:get-preferences' });
      copyEnabled = copyOnNoFieldFromSettings(preference);
    } catch { copyEnabled = false; }
    if (!isCurrent()) return undefined;
    if (!copyEnabled) return 'disabled';
    const copied = await copyText(result.fillValue, isCurrent);
    return copied ? 'copied' : isCurrent() ? 'failed' : undefined;
  };
  const copyAction = (value: string, isCurrent: () => boolean, onCopied: () => void): StatusAction => ({
    label: text.copy,
    onClick: async signal => {
      const active = () => !signal.aborted && isCurrent();
      const copied = await copyText(value, active);
      if (!active()) return false;
      if (copied) onCopied();
      else void runtime.sendMessage({ type: 'captcha:record-activity', outcome: 'failed', diagnostic: { trigger: 'explicit', reason: 'clipboard_write_failed' } }).catch(() => undefined);
      return copied;
    },
    successMessage: text.copied,
    failureMessage: text.copyFailed,
  });
  const cancelImage = (image: HTMLImageElement) => {
    statusTokens.delete(image);
    workflow.cancel?.(image);
    clearWorkflowStatus(image);
  };
  const displayed = {
    cancel: cancelImage,
    cancelAll,
    invalidate: cancelImage,
    run: async (...args: Parameters<typeof workflow.run>) => {
      if (args[1] === 'automatic' && !automaticEnabled) return { state: 'stale', candidateId: '' } as const;
      if (args[1] === 'automatic' && dismissedRevisions.get(args[0]) === imageRevision(args[0])) return { state: 'stale', candidateId: '' } as const;
      const generation = args[1] === 'automatic' ? lifecycleGeneration : ++lifecycleGeneration;
      const token = Symbol();
      statusTokens.set(args[0], token);
      const snapshot = snapshotForImage(args[0]);
      const binding = bindings.text;
      const shouldShow = args[1] !== 'automatic'
        || (binding !== undefined && resolveTextBinding(binding)?.image === args[0])
        || (snapshot !== undefined && evaluateLocation({ bound: false, candidate: snapshot.candidate.candidate }).eligible);
      const revision = imageRevision(args[0]);
      const page = location.href;
      const isCurrentStatus = () => shouldShow && lifecycleGeneration === generation && statusTokens.get(args[0]) === token
        && (args[1] !== 'automatic' || automaticEnabled) && page === location.href && args[0].isConnected
        && imageRevision(args[0]) === revision && isVisible(args[0]);
      let progress: ReturnType<typeof setTimeout> | undefined;
      let closeProgress: (() => void) | undefined;
      if (args[1] !== 'automatic') {
        clearWorkflowStatus();
        let preparing = false;
        void runtime.sendMessage({ type: 'captcha:get-model-status' }).then(model => {
          preparing = typeof model === 'object' && model !== null && 'status' in model && model.status === 'loading';
        }).catch(() => undefined);
        progress = setTimeout(() => {
          if (isCurrentStatus()) closeProgress = showRecognizing(args[0], preparing ? 'preparing' : 'recognizing');
        }, 300);
      }
      const result = await workflow.run(...args).finally(() => {
        clearTimeout(progress);
        closeProgress?.();
      });
      const activity = result.state === 'filled' ? 'filled'
        : result.state === 'needs_confirmation' ? 'confirmation'
          : result.state === 'no_field' ? 'no_field'
            : result.state === 'recognition_failed' || result.state === 'image_unavailable' || result.state === 'permission_denied' || result.state === 'model_unavailable' ? 'failed'
              : 'skipped';
      const detail = snapshotForImage(args[0]);
      const scored = detail === undefined ? undefined : scoreCaptchaCandidate(detail.candidate.candidate);
      const diagnostic = {
        trigger: args[1],
        candidateId: 'candidateId' in result ? result.candidateId : undefined,
        width: detail?.candidate.candidate.width,
        height: detail?.candidate.candidate.height,
        source: imageSourceSummary(args[0]),
        sourceHost: imageSourceHost(args[0]),
        score: scored?.score,
        attrMatch: scored?.attrMatch,
        nearbyMatch: scored?.nearbyMatch,
        scoreReasons: scored === undefined ? undefined : scored.reasons.join(' | '),
        inForm: detail?.candidate.candidate.inForm,
        nearShortInput: detail?.candidate.candidate.nearShortInput,
        recognizedText: 'displayText' in result ? result.displayText : undefined,
        fillValue: 'fillValue' in result ? result.fillValue : undefined,
        confidence: 'confidence' in result ? result.confidence : undefined,
        confidenceThreshold: autoFillConfidence,
        match: result.state === 'filled' ? 'unique' : result.state === 'no_field' ? 'none' : result.state === 'needs_confirmation' && result.reason === 'ambiguous_field' ? 'ambiguous' : undefined,
        reason: 'reason' in result && result.reason !== undefined ? result.reason : result.state,
      };
      const recordActivity = (outcome: string, reason: string | undefined = diagnostic.reason): void => {
        void runtime.sendMessage({ type: 'captcha:record-activity', outcome, diagnostic: { ...diagnostic, reason } }).catch(() => undefined);
      };
      recordActivity(activity);
      if (!isCurrentStatus()) return result;
      if (result.state === 'stale') { clearWorkflowStatus(args[0]); return result; }
      const copyOutcome = await copyNoFieldResult(result, isCurrentStatus);
      if (copyOutcome === 'copied') recordActivity('copied', 'automatic_copy');
      if (copyOutcome === 'failed') recordActivity('failed', 'clipboard_write_failed');
      if (!isCurrentStatus()) return result;
      const field = result.state === 'filled'
        ? detail?.fields.find((item) => item.id === result.fieldId)
        : result.state === 'needs_confirmation' && result.fieldIds.length === 1
          ? detail?.fields.find((item) => item.id === result.fieldIds[0])
          : undefined;
      const onDismiss = () => dismissedRevisions.set(args[0], revision);
      const context = { text, avoid: args[0], onDismiss, isCurrent: isCurrentStatus, recordActivity };
      if (result.state === 'filled' && field) {
        showFilledStatus(result, field.element, context, args[1] === 'automatic' ? 'automatic' : 'explicit');
        return result;
      }
      const retry = () => { setTimeout(() => { if (isCurrentStatus()) void displayed.run(args[0], 'explicit'); }, 0); };
      const actions: StatusAction[] = [];
      if ((result.state === 'needs_confirmation' || result.state === 'no_field') && result.fillValue) {
        const fill = fieldAction(result, detail?.fields ?? [], context);
        if (fill) actions.push(fill);
        if (copyOutcome !== 'copied') actions.push(copyAction(result.fillValue, isCurrentStatus, () => recordActivity('copied', 'user_copied_result')));
      }
      if (result.state === 'permission_denied') {
        if (imageAccess?.image !== args[0] || imageAccess.revision !== revision) {
          imageAccess = { requestId: `${Date.now()}-${Math.random().toString(36).slice(2)}`, image: args[0], revision, imageOrigin: new URL(args[0].currentSrc || args[0].src, location.href).origin };
        }
        actions.push({ label: text.access, kind: 'primary', closeOnSuccess: false,
          onClick: async () => openedPage(await runtime.sendMessage({ type: 'captcha:open-image-access' })), failureMessage: text.refresh });
      }
      if (result.state === 'recognition_failed' || result.state === 'image_unavailable') {
        actions.push({ label: text.retry, kind: 'primary', onClick: retry });
      }
      if (result.state === 'model_unavailable') {
        actions.push({ label: text.reloadModel, kind: 'primary', onClick: async () => { await runtime.sendMessage({ type: 'captcha:retry-model-warmup' }); retry(); } });
      }
      if (args[1] === 'automatic') {
        const actionableAutomatic = result.state === 'filled'
          || (result.state === 'no_field' && (copyOutcome === 'copied' || copyOutcome === 'failed'))
          || (result.state === 'needs_confirmation' && result.fillValue !== undefined && result.fillValue !== '' && actions.length > 0)
          || (result.state === 'permission_denied' && ((binding !== undefined && resolveTextBinding(binding)?.image === args[0]) || (detail !== undefined && evaluateLocation({ bound: false, candidate: detail.candidate.candidate }).tier === 'semantic-structural')));
        if (!actionableAutomatic) return result;
      }
      showWorkflowStatus(result, field?.element ?? args[0], { actions, copyOutcome, onDismiss, avoid: args[0], isCurrent: isCurrentStatus, automatic: args[1] === 'automatic' });
      if (result.state === 'permission_denied' && !imageAccessPrompted) {
        imageAccessPrompted = true;
        void runtime.sendMessage({ type: 'captcha:open-image-access' }).catch(() => undefined);
      }
      return result;
    },
  };
  let observer: ReturnType<typeof observeCaptchaImages> | undefined;
  let recognitionShortcut: RecognitionShortcut = 'middle';
  // Settings revision: bumping it invalidates reads derived from a previous settings snapshot.
  let settingsGeneration = 0;
  const initialSettingsGeneration = settingsGeneration;
  let sliderActivation: SliderActivationState = { policy: 'known', blocked: false };
  void runtime.settings?.read().then(async (settings) => {
    if (settingsGeneration === initialSettingsGeneration) {
      recognitionShortcut = recognitionShortcutFromSettings(settings);
      autoFillEnabled = autoFillFromSettings(settings);
      directFillEnabled = directFillFromSettings(settings);
      autoFillConfidence = autoFillConfidenceFromSettings(settings);
      recognitionModes = recognitionModesFromSettings(settings, location.href);
      uiLocale = resolveUiLocale(interfaceLocaleFromSettings(settings), runtime.uiLanguage ?? 'zh-CN');
      text = CONTENT_TEXT[uiLocale];
      setStatusUiLocale(uiLocale);
      sliderActivation = sliderActivationFromSettings(settings, location.href);
      sliderState.automaticEnabled = topFrame
        ? sliderEnabledFromSettings(settings, location.href)
        : (await runtime.sendMessage({ type: 'captcha:get-slider-frame-state' }).catch(() => undefined) as { enabled?: unknown } | undefined)?.enabled === true;
      if (settingsGeneration !== initialSettingsGeneration) return;
      if (sliderState.automaticEnabled) startSliderObserver();
    }
  }).catch(() => undefined);
  const unsubscribeSettings = runtime.settings?.subscribe((settings) => {
    settingsGeneration += 1;
    const settingsRevision = settingsGeneration;
    void runtime.sendMessage({ type: 'captcha:get-site-state' }).then((state) => {
      if (settingsRevision !== settingsGeneration || !isSiteState(state) || state.enabled === automaticEnabled) return;
      if (state.enabled) enable();
      else disable();
    }).catch(() => undefined);
    recognitionShortcut = recognitionShortcutFromSettings(settings);
    autoFillEnabled = autoFillFromSettings(settings);
    directFillEnabled = directFillFromSettings(settings);
    autoFillConfidence = autoFillConfidenceFromSettings(settings);
    recognitionModes = recognitionModesFromSettings(settings, location.href);
    uiLocale = resolveUiLocale(interfaceLocaleFromSettings(settings), runtime.uiLanguage ?? 'zh-CN');
    text = CONTENT_TEXT[uiLocale];
    setStatusUiLocale(uiLocale);
    sliderActivation = sliderActivationFromSettings(settings, location.href);
    void (async () => {
      const nextSliderEnabled = topFrame
        ? sliderEnabledFromSettings(settings, location.href)
        : (await runtime.sendMessage({ type: 'captcha:get-slider-frame-state' }).catch(() => undefined) as { enabled?: unknown } | undefined)?.enabled === true;
      if (settingsRevision !== settingsGeneration) return;
      if (nextSliderEnabled !== sliderState.automaticEnabled) sliderState.generation += 1;
      sliderState.automaticEnabled = nextSliderEnabled;
      if (sliderState.automaticEnabled) startSliderObserver();
      else stopSlider();
    })();
  });
  const documentWithShortcut = document as Document & { __localCaptchaShortcutCleanup?: () => void };
  documentWithShortcut.__localCaptchaShortcutCleanup?.();
  const shortcutImage = (event: Event): HTMLImageElement | undefined => {
    if (!(event instanceof MouseEvent) || !matchesShortcut(event, recognitionShortcut)) return undefined;
    const target = event.composedPath().find((node) => node instanceof Element) ?? event.target;
    const image = target instanceof Element ? target.closest('img') : undefined;
    return image instanceof HTMLImageElement && isVisible(image) ? image : undefined;
  };
  const onShortcutDown = (event: Event): void => {
    if (bindings.picking) return;
    const image = shortcutImage(event);
    if (image === undefined) return;
    event.preventDefault();
    void displayed.run(image, 'explicit');
  };
  const suppressShortcutDefault = (event: Event): void => { if (shortcutImage(event) !== undefined) event.preventDefault(); };
  window.addEventListener('mousedown', onShortcutDown, true);
  window.addEventListener('click', suppressShortcutDefault, true);
  window.addEventListener('auxclick', suppressShortcutDefault, true);
  /** Coordinates an input event carries in this frame, if any. */
  const inputPoint = (event: Event): { x: number; y: number } | undefined => {
    const value = event as Event & { clientX?: unknown; clientY?: unknown };
    return typeof value.clientX === 'number' && typeof value.clientY === 'number' && Number.isFinite(value.clientX) && Number.isFinite(value.clientY)
      ? { x: value.clientX, y: value.clientY }
      : undefined;
  };
  /** Whether the event landed on the slider control this frame knows about, bound or detected. */
  const hitsSliderControl = (event: Event): boolean => {
    const target = event.target;
    const targetElement = target instanceof Element ? target : undefined;
    const boundSlider = sliderElements();
    const sliderTarget = boundSlider === undefined ? visibleSliderInteractionTarget(document) : boundSlider?.handle;
    return targetElement !== undefined && sliderTarget !== undefined && (sliderTarget === targetElement || sliderTarget.contains(targetElement));
  };
  /**
   * Whether a press is the extension's own. The solver announces the point it is about to press, so a
   * hit test is only a fallback: an overlay above the handle would otherwise read as user interference.
   */
  const isAutomationPress = (event: Event): boolean => {
    const declared = sliderState.automationPressPoint;
    const pressed = inputPoint(event);
    if (declared !== undefined && pressed !== undefined &&
      Math.abs(pressed.x - declared.x) <= AUTOMATION_PRESS_RADIUS_PX && Math.abs(pressed.y - declared.y) <= AUTOMATION_PRESS_RADIUS_PX) return true;
    return hitsSliderControl(event);
  };
  /** Records what the frame actually received while the automation holds the pointer, for drag verification. */
  const noteAutomationInput = (event: Event): void => {
    if ((event as Event & { isTrusted?: boolean }).isTrusted === false) return;
    if ((event.type !== 'pointermove' && event.type !== 'pointerdown') || Date.now() > sliderState.automationPressArmedUntil) return;
    const point = inputPoint(event);
    if (point === undefined) return;
    sliderState.automationInput = { type: event.type, x: point.x, y: point.y, target: elementLabel(event.target instanceof Element ? event.target : null) };
  };
  window.addEventListener('pointermove', noteAutomationInput, true);
  window.addEventListener('pointerdown', noteAutomationInput, true);
  const noteUserInput = (event: Event): void => {
    if ((event as Event & { isTrusted?: boolean }).isTrusted === false) return;
    if (!isSliderInputKind(event.type)) return;
    const at = Date.now();
    if (event.type === 'pointerdown' && at <= sliderState.automationPressArmedUntil && isAutomationPress(event)) {
      sliderState.automationPressArmedUntil = 0;
      sliderState.lastUserInputAt = at - SLIDER_USER_INPUT_COOLDOWN_MS;
      return;
    }
    sliderState.lastUserInputAt = at;
    sliderState.lastUserInputKind = event.type;
    const isSliderControl = hitsSliderControl(event);
    if (sliderState.automaticEnabled && isSliderControl) {
      if (sliderState.settled?.state === 'success') {
        sliderState.settled = undefined;
        sliderState.lastAttempt = undefined;
      }
    }
    if (sliderState.automaticEnabled && isSliderControl && sliderState.settled === undefined && sliderState.runGeneration !== undefined) {
      sliderState.interruptedByUser = true;
      sliderNotice({ state: 'user-active' });
      if (sliderState.userActivityTimer !== undefined) clearTimeout(sliderState.userActivityTimer);
      const releaseUserActivity = (): void => {
        sliderState.userActivityTimer = undefined;
        const remaining = SLIDER_USER_INPUT_COOLDOWN_MS - (Date.now() - sliderState.lastUserInputAt);
        if (remaining > 0) {
          sliderState.userActivityTimer = setTimeout(releaseUserActivity, remaining);
          return;
        }
        clearSliderUserActivityStatus();
        sliderState.lastAttempt = undefined;
        sliderState.retryAfterUserActivity = true;
        sliderState.timer = setTimeout(() => { void scanSlider(); }, 0);
      };
      sliderState.userActivityTimer = setTimeout(releaseUserActivity, SLIDER_USER_INPUT_COOLDOWN_MS);
    }
  };
  window.addEventListener('pointerdown', noteUserInput, true);
  window.addEventListener('keydown', noteUserInput, true);
  window.addEventListener('wheel', noteUserInput, true);
  documentWithShortcut.__localCaptchaShortcutCleanup = () => {
    bindings.dispose();
    disable();
    globalThis.navigation?.removeEventListener('currententrychange', onNavigation);
    sliderState.generation += 1;
    window.removeEventListener('mousedown', onShortcutDown, true);
    window.removeEventListener('click', suppressShortcutDefault, true);
    window.removeEventListener('auxclick', suppressShortcutDefault, true);
    window.removeEventListener('pointerdown', noteUserInput, true);
    window.removeEventListener('keydown', noteUserInput, true);
    window.removeEventListener('wheel', noteUserInput, true);
    window.removeEventListener('focus', scheduleSliderScan);
    document.removeEventListener('visibilitychange', scheduleSliderScan);
    stopSlider();
    unsubscribeSettings?.();
  };
  const enable = () => {
    if (!automaticEnabled) lifecycleGeneration += 1;
    automaticEnabled = true;
    if (!bindings.ready || bindings.picking) return;
    observer ??= observeCaptchaImages(displayed, document, {
      boundImage: () => {
        const binding = bindings.text;
        return binding ? resolveTextBinding(binding)?.image ?? null : undefined;
      },
      onSkip: (skip) => { void Promise.resolve(runtime.sendMessage({ type: 'captcha:record-activity', outcome: 'skipped', diagnostic: { trigger: 'automatic', ...skip } })).catch(() => undefined); },
    });
  };
  const stopObserving = () => {
    if (observer) observer.disconnect(); // Also calls displayed.cancelAll.
    else cancelAll();
    observer = undefined;
  };
  const disable = () => {
    automaticEnabled = false;
    stopObserving();
  };
  const bindings = createPageBindings(runtime.bindings, {
    sendMessage: runtime.sendMessage,
    get locale() { return uiLocale; },
    get busy() { return sliderState.runGeneration !== undefined; },
    onStart() {
      stopObserving();
      sliderState.generation += 1;
      clearSliderStatus();
    },
    onFinish(binding) {
      resetSliderChallenge();
      if (binding?.kind === 'text') {
        const target = resolveTextBinding(binding);
        if (target) void displayed.run(target.image, 'explicit');
      }
      if (automaticEnabled) enable();
      if (binding?.kind === 'slider' && !sliderState.automaticEnabled) {
        const generation = sliderState.generation;
        setTimeout(() => {
          if (generation !== sliderState.generation || bindings.picking || binding.scope !== bindingScope(location.href)) return;
          sliderNotice({ state: 'running' }, false);
          void runtime.sendMessage({ type: 'captcha:run-bound-slider' }).catch(() => undefined).then((result) => {
            if (generation === sliderState.generation && !bindings.picking) sliderNotice(isSliderRunResult(result) ? result : { state: 'failed' }, false);
          });
        }, SLIDER_USER_INPUT_COOLDOWN_MS);
      }
      scheduleSliderScan();
    },
  });
  globalThis.navigation?.addEventListener('currententrychange', onNavigation);
  const messageHandlers: Record<string, (message: Record<string, unknown>) => Promise<unknown> | undefined> = {
    'captcha:ping': () => Promise.resolve({ ok: true }),
    'captcha:begin-binding': bindings.begin,
    'captcha:binding-status': () => Promise.resolve(bindings.status()),
    'captcha:get-image-access': () => {
      return Promise.resolve(imageAccess !== undefined && imageAccess.image.isConnected && imageRevision(imageAccess.image) === imageAccess.revision
        ? { requestId: imageAccess.requestId, imageOrigin: imageAccess.imageOrigin }
        : undefined);
    },
    'captcha:retry-image': (message) => {
      if (imageAccess === undefined || message['requestId'] !== imageAccess.requestId || !imageAccess.image.isConnected || imageRevision(imageAccess.image) !== imageAccess.revision) return Promise.resolve({ state: 'stale' });
      const image = imageAccess.image;
      imageAccess = undefined;
      clearWorkflowStatus();
      void displayed.run(image, 'explicit');
      return Promise.resolve({ queued: true });
    },
    'captcha:auto-enable': () => { siteStateSettled = true; enable(); return Promise.resolve({ enabled: true }); },
    'captcha:auto-disable': () => { siteStateSettled = true; disable(); return Promise.resolve({ enabled: false }); },
    'captcha:scan': () => { enable(); return Promise.resolve({ queued: true }); },
    'captcha:page-context': () => {
      return bindings.loaded.then(async () => {
        const binding = bindings.text;
        if (binding !== undefined && resolveTextBinding(binding) !== undefined) return { kind: 'text' };
        if (sliderElements()) return { kind: 'slider' };
        const slider = await discoverSlider();
        if (slider.state === 'ready') return { kind: 'slider' };
        // A verification control the user is allowed to activate is this page's CAPTCHA. Asking for a
        // text reading instead leaves a widget like "Click to verify" untouched.
        // A site remembered as "the click revealed no slider" still has a slider the user can start by
        // hand. A generic button the policy merely declines to click is not a slider page at all.
        if (slider.state === 'activatable' && (sliderActivation.blocked || sliderActivationAllowed(slider, sliderActivation.policy, sliderActivation.blocked))) return { kind: 'slider' };
        const foundText = locatePage(snapshotImages(document).map((snapshot) => ({
          item: snapshot,
          input: { bound: false, candidate: snapshot.candidate },
        }))).winner !== null;
        return { kind: foundText ? 'text' : 'none' };
      });
    },
    'captcha:recognize-page': async () => {
      if (bindings.picking || !bindings.ready) return { state: 'stale' };
      const binding = bindings.text;
      const target = binding === undefined ? undefined : resolveTextBinding(binding);
      if (target !== undefined) return displayed.run(target.image, 'explicit');
      const choose = () => {
        const images = snapshotImages(document);
        const location = locatePage(images.map((snapshot) => ({
          item: snapshot,
          input: { bound: false, candidate: snapshot.candidate },
        })));
        // An explicit read follows the same page decision as an automatic one. When the page holds a
        // single image, the user's request is itself the tie-breaker; with several, guessing is worse
        // than doing nothing.
        return location.winner ?? (images.length === 1 ? images[0] : undefined);
      };
      let chosen = choose();
      if (chosen === undefined) {
        // Explicit recognition may be the only way to reveal a collapsed verification widget.
        const activator = visibleSliderInteractionTarget(document);
        if (activator !== undefined) {
          activator.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
          await new Promise((resolve) => setTimeout(resolve, 700));
          chosen = choose();
        }
      }
      if (chosen === undefined) {
        lifecycleGeneration += 1;
        const result = { state: 'no_candidate' as const };
        void runtime.sendMessage({ type: 'captcha:record-activity', outcome: 'failed', diagnostic: { trigger: 'explicit', reason: binding === undefined ? 'no_candidate' : 'binding_target_unavailable' } }).catch(() => undefined);
        showWorkflowStatus(result, undefined, binding === undefined ? undefined : { detail: text.staleBinding });
        return result;
      }
      return displayed.run(chosen.element, 'explicit');
    },
    'captcha:slider-discover': () => {
      if (bindings.picking || !bindings.ready) return Promise.resolve({ state: 'not-found' });
      return discoverSlider().then((discovery) => {
        if (discovery.state !== 'ready' && discovery.state !== 'activatable') return discovery;
        return { ...discovery, recentUserInput: Date.now() - sliderState.lastUserInputAt < SLIDER_USER_INPUT_COOLDOWN_MS, pageVisible: document.visibilityState === 'visible', pageFocused: frameHasFocus() };
      });
    },
    'captcha:slider-frame-offset': (message) => {
      if (!topFrame) return undefined;
      const frameUrl = message['frameUrl'];
      if (typeof frameUrl !== 'string') return Promise.resolve(undefined);
      let target: URL;
      try { target = new URL(frameUrl); } catch { return Promise.resolve(undefined); }
      const visibleFrames = [...document.querySelectorAll('iframe')].flatMap((frame) => {
        const rect = frame.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1 || rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) return [];
        try {
          const source = new URL(frame.src, location.href);
          return [{ frame, source }];
        } catch { return []; }
      });
      const targetUrl = target.href.split('#', 1)[0];
      const exactMatches = visibleFrames.filter(({ source }) => source.href.split('#', 1)[0] === targetUrl);
      const candidates = exactMatches.length > 0 ? exactMatches : visibleFrames.filter(({ source }) => source.origin === target.origin);
      if (candidates.length !== 1) return Promise.resolve(undefined);
      const frame = candidates[0]!.frame;
      const rect = frame.getBoundingClientRect();
      // The child's viewport starts after the frame's border and padding, which `clientLeft` alone omits.
      const style = getComputedStyle(frame);
      const paddingLeft = Number.parseFloat(style.paddingLeft);
      const paddingTop = Number.parseFloat(style.paddingTop);
      return Promise.resolve({
        x: rect.left + frame.clientLeft + (Number.isFinite(paddingLeft) ? paddingLeft : 0),
        y: rect.top + frame.clientTop + (Number.isFinite(paddingTop) ? paddingTop : 0),
        viewportWidth: innerWidth,
        viewportHeight: innerHeight,
      });
    },
    'captcha:slider-presence': () => {
      return discoverSlider().then((discovery) => ({ present: discovery.state === 'ready' || discovery.state === 'activatable' }));
    },
    'captcha:slider-outcome': (message) => {
      const revision = message['revision'];
      if (typeof revision !== 'string') return Promise.resolve({ outcome: 'uncertain' });
      const bound = sliderElements();
      return observeSliderOutcome(revision, document, bound).then((outcome) => ({ outcome, text: sliderOutcomeText(document, bound) }));
    },
    'captcha:slider-user-active': () => {
      const active = Date.now() - sliderState.lastUserInputAt < SLIDER_USER_INPUT_COOLDOWN_MS;
      return Promise.resolve(active
        ? { active: true, at: sliderState.lastUserInputAt, ...(sliderState.lastUserInputKind === undefined ? {} : { kind: sliderState.lastUserInputKind }) }
        : { active: false });
    },
    'captcha:slider-input-record': () => {
      const input = sliderState.automationInput;
      sliderState.automationInput = undefined;
      return Promise.resolve({ input });
    },
    'captcha:slider-automation-press': (message) => {
      const x = message['x'];
      const y = message['y'];
      const point = typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
      sliderState.automationPressArmedUntil = Date.now() + AUTOMATION_PRESS_ARM_MS;
      sliderState.automationPressPoint = point;
      sliderState.automationInput = undefined;
      const target = point === undefined ? undefined : pressTargetLabel(point);
      return Promise.resolve({ armed: true, ...(target === undefined ? {} : { target }) });
    },
    'captcha:slider-automation-disarm': () => {
      sliderState.automationPressArmedUntil = 0;
      sliderState.automationPressPoint = undefined;
      return Promise.resolve({ armed: false });
    },
    'captcha:context-image': (message) => {
      const source = message['srcUrl'];
      const matches = typeof source === 'string' ? Array.from(document.querySelectorAll('img')).filter((image) => isVisible(image) && (image.currentSrc === source || image.src === source)) : [];
      if (matches.length === 1) return displayed.run(matches[0]!, 'context');
      lifecycleGeneration += 1;
      const result = matches.length === 0 ? { state: 'no_candidate' as const }
        : { state: 'ambiguous_image' as const, candidateIds: matches.map((image) => snapshotForImage(image)?.candidate.id).filter((id): id is string => id !== undefined) };
      void runtime.sendMessage({ type: 'captcha:record-activity', outcome: 'failed', diagnostic: { trigger: 'context', reason: result.state } }).catch(() => undefined);
      showWorkflowStatus(result);
      return Promise.resolve(result);
    },
    'captcha:get-status': () => Promise.resolve({ enabled: observer !== undefined }),
  };
  runtime.onMessage.addListener(createRuntimeMessageListener((message) => {
    if (!isMessageRecord(message)) return undefined;
    const type = message['type'];
    return (typeof type === 'string' ? messageHandlers[type] : undefined)?.(message);
  }));
  // Whether the first site-state answer still owns the decision. Bumped by an explicit enable or
  // disable, not by recognition activity, so an early explicit read cannot cancel automatic filling.
  let siteStateSettled = false;
  void Promise.resolve(runtime.sendMessage({ type: 'captcha:get-site-state' })).then((state) => {
    if (siteStateSettled) return;
    siteStateSettled = true;
    if (isSiteState(state) && state.enabled) enable();
  }).catch(() => { siteStateSettled = true; });
  const scanSlider = async (): Promise<void> => {
    sliderState.timer = undefined;
    if (!sliderState.automaticEnabled || bindings.picking || !bindings.ready || sliderState.runGeneration !== undefined || document.visibilityState !== 'visible' || !frameHasFocus()) return;
    const generation = sliderState.generation;
    const userCooldown = SLIDER_USER_INPUT_COOLDOWN_MS - (Date.now() - sliderState.lastUserInputAt);
    if (userCooldown > 0) {
      sliderState.timer = setTimeout(() => { void scanSlider(); }, userCooldown);
      return;
    }
    const discovery = await discoverSlider();
    if (generation !== sliderState.generation || !sliderState.automaticEnabled) return;
    if (document.visibilityState !== 'visible' || !frameHasFocus()) return;
    const discoveryDiagnostic = discovery.state === 'ambiguous' ? 'ambiguous-candidates'
      : discovery.state === 'unsupported' ? 'unsupported-structure'
        : !topFrame && isCaptchaFrameUrl(location.href) && discovery.state === 'not-found' ? 'no-supported-structure'
          : undefined;
    if (discoveryDiagnostic !== undefined && discoveryDiagnostic !== sliderState.lastDiscoveryDiagnostic) {
      sliderState.lastDiscoveryDiagnostic = discoveryDiagnostic;
      void runtime.sendMessage({
        type: 'captcha:record-slider-diagnostic',
        outcome: discovery.state === 'not-found' ? 'not-found' : 'unsupported',
        diagnostic: { reason: discoveryDiagnostic },
      }).catch(() => undefined);
    } else if (discoveryDiagnostic === undefined) sliderState.lastDiscoveryDiagnostic = undefined;
    const cooldownAfterDiscovery = SLIDER_USER_INPUT_COOLDOWN_MS - (Date.now() - sliderState.lastUserInputAt);
    if (cooldownAfterDiscovery > 0) {
      sliderState.timer = setTimeout(() => { void scanSlider(); }, cooldownAfterDiscovery);
      return;
    }
    if (discovery.state === 'activatable' && !sliderActivationAllowed(discovery, sliderActivation.policy, sliderActivation.blocked)) return;
    const key = sliderDiscoveryKey(discovery);
    if (sliderState.settled !== undefined) {
      if (key === undefined) {
        sliderState.settled.observedAbsent = true;
        sliderState.observedCandidate = undefined;
        return;
      }
      if (sliderState.settled.keys.includes(key) && !sliderState.settled.observedAbsent) return;
      sliderState.settled = undefined;
      sliderState.lastAttempt = undefined;
    }
    if (key === undefined) {
      sliderState.observedCandidate = undefined;
      sliderState.lastAttempt = undefined;
      return;
    }
    if (key !== sliderState.observedCandidate) {
      sliderState.observedCandidate = key;
      scheduleSliderScan();
      return;
    }
    if (key === sliderState.lastAttempt) return;
    sliderState.lastAttempt = key;
    sliderState.retryAfterUserActivity = false;
    sliderState.runGeneration = generation;
    sliderState.interruptedByUser = false;
    // Announce the takeover only once the slider itself is on screen: an activator click often
    // reveals no slider, and a page that was never draggable should show no passing notice.
    if (discovery.state === 'ready') sliderNotice({ state: 'running' });
    try {
      const result = await runtime.sendMessage({ type: 'captcha:slider-auto-run', revision: key });
      if (generation !== sliderState.generation || !sliderState.automaticEnabled) return;
      const sliderResult = isSliderRunResult(result) ? result : { state: 'failed' as const };
      const silentSliderResult = sliderResult.state === 'policy-blocked'
        || sliderResult.state === 'page-inactive'
        || (sliderResult.state === 'not-found' && sliderResult.reason === 'no-slider-after-activation')
        || (sliderResult.state === 'permission-denied' && sliderResult.reason !== 'debugger-not-granted')
        || ((sliderResult.state === 'not-found' || sliderResult.state === 'unsupported') && discovery.state !== 'ready');
      if (sliderState.interruptedByUser && sliderResult.state !== 'success') {
        // The user-active panel owns feedback until its cooldown clears it.
      } else if (silentSliderResult) {
        if (sliderResult.state === 'not-found' && sliderResult.reason === 'no-slider-after-activation') {
          sliderActivation = { ...sliderActivation, blocked: true };
        }
        clearSliderStatus();
      } else {
        sliderNotice(sliderResult);
      }
      if (sliderResult.state === 'success') {
        const challengeKey = typeof sliderResult.challengeRevision === 'string' ? `ready|${sliderResult.challengeRevision}` : key;
        sliderState.settled = { keys: challengeKey === key ? [key] : [key, challengeKey], state: 'success', observedAbsent: false };
      } else if (sliderResult.state === 'low-confidence' || (sliderResult.state === 'failed' && sliderResult.reason === 'challenge-rejected')) {
        const challengeKey = typeof sliderResult.challengeRevision === 'string' ? `ready|${sliderResult.challengeRevision}` : key;
        sliderState.settled = { keys: challengeKey === key ? [key] : [key, challengeKey], state: 'rejected', observedAbsent: false };
      }
    } catch {
      if (generation === sliderState.generation && sliderState.automaticEnabled) clearSliderStatus();
    } finally {
      if (sliderState.runGeneration === generation) sliderState.runGeneration = undefined;
      if (generation !== sliderState.generation || !sliderState.automaticEnabled) return;
      if (sliderState.retryAfterUserActivity) {
        sliderState.lastAttempt = undefined;
        sliderState.retryAfterUserActivity = false;
      }
      scheduleSliderScan();
    }
  };
  function scheduleSliderScan(): void {
    if (!sliderState.automaticEnabled) return;
    if (sliderState.timer !== undefined) clearTimeout(sliderState.timer);
    sliderState.timer = setTimeout(() => { void scanSlider(); }, 250);
  }
  const startSliderObserver = (): void => {
    if (!sliderState.automaticEnabled || !bindings.ready || sliderState.observer !== undefined) return;
    sliderState.observer = new MutationObserver(scheduleSliderScan);
    sliderState.observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'src'] });
    scheduleSliderScan();
  };
  window.addEventListener('focus', scheduleSliderScan);
  document.addEventListener('visibilitychange', scheduleSliderScan);
  startSliderObserver();
  bindings.connect(initial => {
    if (initial) workflow.cancelAll?.();
    else stopObserving();
    sliderState.generation += 1;
    resetSliderChallenge();
    sliderState.lastDiscoveryDiagnostic = undefined;
    if (automaticEnabled) enable();
    startSliderObserver();
    scheduleSliderScan();
  });
  return { workflow: displayed, enable, disable, directFillEnabled: () => directFillEnabled };
}

export default defineContentScript({ matches: [], registration: 'runtime', main() {
  const runtimeState = globalThis as typeof globalThis & { __localCaptchaContentRuntimeStarted?: boolean };
  if (runtimeState.__localCaptchaContentRuntimeStarted) return;
  runtimeState.__localCaptchaContentRuntimeStarted = true;
  const runtime = browser.runtime;
  const content = createRuntimeContent({
    sendMessage: (message) => sendRuntimeMessage(runtime, message),
    onMessage: runtime.onMessage,
    uiLanguage: browser.i18n.getUILanguage(),
    bindings: {
      async read() { return (await browser.storage.local.get(BINDINGS_STORAGE_KEY))[BINDINGS_STORAGE_KEY]; },
      subscribe(listener) {
        const handle = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
          if (areaName === 'local' && Object.hasOwn(changes, BINDINGS_STORAGE_KEY)) listener(changes[BINDINGS_STORAGE_KEY]?.newValue);
        };
        browser.storage.onChanged.addListener(handle);
        return () => browser.storage.onChanged.removeListener(handle);
      },
    },
    settings: {
      async read() { return (await browser.storage.local.get(SETTINGS_STORAGE_KEY))[SETTINGS_STORAGE_KEY]; },
      subscribe(listener) {
        const handle = (changes: Record<string, { newValue?: unknown }>, areaName: string) => {
          if (areaName === 'local' && Object.hasOwn(changes, SETTINGS_STORAGE_KEY)) listener(changes[SETTINGS_STORAGE_KEY]?.newValue);
        };
        browser.storage.onChanged.addListener(handle);
        return () => browser.storage.onChanged.removeListener(handle);
      },
    },
  });
  if (window !== window.top && isCaptchaFrameUrl(location.href)) {
    void sendRuntimeMessage(runtime, { type: 'captcha:register-slider-frame' }).catch(() => undefined);
  }
  return content;
} });
