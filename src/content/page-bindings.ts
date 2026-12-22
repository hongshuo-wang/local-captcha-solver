import { isBindingFailureReason, parseBindingDiagnostic } from '../platform/binding-diagnostics';
import { bindingScope, isBindingKind, parseBindings, withoutBinding, type CaptchaBinding } from '../platform/binding-store';
import type { UiLocale } from '../platform/i18n';
import { discoverSliderChallenge } from '../slider/challenge-discovery';
import { startBindingPicker, type BindingValidation } from './binding-picker';
import { bindingTargetState, pageBinding, resolveSliderBinding, resolveTextBinding } from './binding-targets';

export interface BindingSource {
  read(): Promise<unknown>;
  subscribe(listener: (bindings: unknown) => void): () => void;
}

interface BindingHost {
  readonly locale: UiLocale;
  readonly busy: boolean;
  sendMessage(message: unknown): Promise<unknown>;
  onStart(): void;
  onFinish(binding?: CaptchaBinding): void;
}

function checkSaveResult(result: unknown): void {
  if (typeof result === 'object' && result !== null) {
    if ('ok' in result && result.ok === true) return;
    if ('reason' in result && isBindingFailureReason(result.reason)) throw new Error(result.reason);
  }
  throw new Error('save-failed');
}

async function validate(binding: CaptchaBinding): Promise<BindingValidation> {
  if (binding.kind === 'text') return resolveTextBinding(binding) === undefined ? 'changed' : 'ok';
  const elements = resolveSliderBinding(binding);
  if (elements === undefined) return 'changed';
  return (await discoverSliderChallenge(document, elements)).state === 'ready' ? 'ok' : 'unsupported';
}

export function createPageBindings(source: BindingSource | undefined, host: BindingHost) {
  let entries: CaptchaBinding[] = [];
  let ready = source === undefined;
  let loaded = Promise.resolve();
  let readSnapshot: (() => Promise<void>) | undefined;
  let unsubscribe: (() => void) | undefined;
  let closePicker: (() => void) | undefined;
  let startToken: symbol | undefined = Symbol();

  function connect(onChange: (initial: boolean) => void) {
    if (!source) return;
    const update = (value: unknown) => {
      const next = parseBindings(value);
      if (!startToken || (ready && JSON.stringify(next) === JSON.stringify(entries))) return;
      const initial = !ready;
      entries = next;
      ready = true;
      onChange(initial);
    };
    // A notification can supply the first snapshot before the read resolves.
    readSnapshot = () => source.read().then(value => { if (!ready) update(value); }).catch(() => undefined);
    loaded = readSnapshot();
    unsubscribe = source.subscribe(update);
  }

  async function begin(message: Record<string, unknown>) {
    const kind = message['kind'];
    const page = location.href;
    if (!isBindingKind(kind) || message['scope'] !== bindingScope(page)) return { started: false, reason: 'invalid-binding' };
    if (!startToken) return { started: false, reason: 'page-closed' };
    if (host.busy) return { started: false, reason: 'operation-in-progress' };
    const token = Symbol();
    startToken = token;
    const interruption = () => {
      if (startToken !== token) return { started: false, reason: 'interrupted' };
      if (location.href !== page) return { started: false, reason: 'page-changed' };
      if (host.busy) return { started: false, reason: 'operation-in-progress' };
    };
    await loaded;
    if (!ready && readSnapshot && !interruption()) {
      loaded = readSnapshot();
      await loaded;
    }
    const beforeCancel = interruption();
    if (beforeCancel) return beforeCancel;
    if (!ready) return { started: false, reason: 'bindings-not-ready' };
    await host.sendMessage({ type: 'captcha:cancel-slider' }).catch(() => undefined);
    const beforeOpen = interruption();
    if (beforeOpen) return beforeOpen;
    closePicker?.();
    host.onStart();
    closePicker = startBindingPicker({
      kind, locale: host.locale, validate,
      attemptId: parseBindingDiagnostic({ attemptId: message['attemptId'], kind, step: 'intro', event: 'started' })?.attemptId,
      record(diagnostic) { void host.sendMessage({ type: 'captcha:record-binding', diagnostic }).catch(() => undefined); },
      async save(binding) { checkSaveResult(await host.sendMessage({ type: 'captcha:save-binding', binding })); },
      onFinish(binding) {
        closePicker = undefined;
        if (binding) entries = [...withoutBinding(entries, binding.scope, binding.kind), binding];
        host.onFinish(binding);
      },
    });
    return { started: true };
  }

  function status() {
    const text = pageBinding(entries, 'text');
    const slider = pageBinding(entries, 'slider');
    return { text: text ? bindingTargetState(text) : 'none', slider: slider ? bindingTargetState(slider) : 'none' };
  }

  return {
    connect, begin, status,
    cancelPendingStart() { if (startToken) startToken = Symbol(); },
    get picking() { return closePicker !== undefined; },
    get ready() { return ready; },
    get loaded() { return loaded; },
    get text() { return pageBinding(entries, 'text'); },
    get slider() { return pageBinding(entries, 'slider'); },
    dispose() {
      startToken = undefined;
      closePicker?.();
      unsubscribe?.();
    },
  };
}
