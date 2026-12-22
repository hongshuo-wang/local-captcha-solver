import type { WorkflowResult } from '../core/types';
import { pageStatusText, type UiLocale } from '../platform/i18n';
import { visibleSliderTargets } from '../slider/challenge-discovery';
import type { SliderRunResult } from '../slider/types';
import theme from '../ui/theme.css?raw';
import { imageRevision, isVisible } from './dom-snapshot';
import { mountPageOverlay } from './page-overlay';
import styles from './status-ui.css?raw';

export type CopyOutcome = 'copied' | 'disabled' | 'failed';
export type StatusTone = 'running' | 'success' | 'warning' | 'error' | 'neutral';

export interface StatusAction {
  label: string;
  onClick: (signal: AbortSignal) => boolean | void | Promise<boolean | void>;
  kind?: 'primary' | 'secondary';
  successMessage?: string;
  failureMessage?: string;
  closeOnSuccess?: boolean;
}

export interface WorkflowStatusOptions {
  actions?: readonly StatusAction[];
  copyOutcome?: CopyOutcome;
  onDismiss?: () => void;
  avoid?: Element;
  detail?: string;
  automatic?: boolean;
  confirmed?: boolean;
  isCurrent?: () => boolean;
}

type StatusKind = 'workflow' | 'slider' | 'slider-user-active';
interface Notice extends WorkflowStatusOptions {
  message: string;
  tone: StatusTone;
  kind: StatusKind;
  anchor?: Element;
  highlight?: Element;
  value?: string;
  compact?: boolean;
  timeout?: number;
  toast?: boolean;
}

let text: typeof pageStatusText[UiLocale] = pageStatusText.zh_CN;
export function setStatusUiLocale(locale: UiLocale): void { text = pageStatusText[locale]; }

let current: { notice: Notice; dispose: () => void } | undefined;
let pendingDrag: ReturnType<typeof setTimeout> | undefined;

function clearCurrent(): void {
  current?.dispose();
  current = undefined;
}

function priority(notice: Notice): number {
  if (notice.actions?.length) return notice.toast ? 3 : 4;
  if (notice.tone === 'success') return 0;
  if (notice.tone === 'running') return 1;
  return 2;
}

function position(host: HTMLElement, anchor?: Element, avoid?: Element, pinned = false): void {
  const bounds = host.getBoundingClientRect();
  const width = bounds.width || 220;
  const height = bounds.height || 36;
  const view = globalThis.visualViewport;
  const vw = view?.width || innerWidth;
  const vh = view?.height || innerHeight;
  const x = view?.offsetLeft || 0;
  const y = view?.offsetTop || 0;
  const pad = vw <= 310 ? 4 : 12;
  const inset = x + pad;
  const right = Math.max(inset, x + vw - width - pad);
  const bottom = Math.max(y + 12, y + vh - height - 12);
  if (pinned) {
    // Keep the control under the pointer unless a longer message would push it offscreen.
    if (bounds.width && (bounds.left < inset || bounds.left > right)) host.style.left = `${Math.min(right, Math.max(inset, bounds.left))}px`;
    if (bounds.height && (bounds.top < y + 12 || bounds.top > bottom)) host.style.top = `${Math.min(bottom, Math.max(y + 12, bounds.top))}px`;
    return;
  }
  const form = anchor?.closest('form');
  const scope = form ?? anchor?.closest('dialog, [role="dialog"]') ?? document;
  const blockers = Array.from(scope.querySelectorAll('button, [role="button"], input, textarea, select'))
    .filter(el => el !== anchor && el !== avoid).map(el => el.getBoundingClientRect())
    .filter(rect => rect.width && rect.height && rect.bottom > y && rect.top < y + vh);
  const candidates: { left: number; top: number }[] = [];
  const beside = (rect: DOMRect) => {
    if (rect.bottom <= y || rect.top >= y + vh || rect.right <= x || rect.left >= x + vw) return;
    candidates.push(
      { left: rect.right + 10, top: rect.top }, { left: rect.left, top: rect.bottom + 8 },
      { left: rect.left, top: rect.top - height - 8 }, { left: rect.left - width - 10, top: rect.top },
    );
  };
  for (const element of new Set([anchor, avoid])) {
    if (!element?.isConnected) continue;
    const rect = element.getBoundingClientRect();
    blockers.push(rect);
    beside(rect);
  }
  if (form) beside(form.getBoundingClientRect());
  candidates.push({ left: right, top: bottom }, { left: right, top: y + 12 }, { left: inset, top: bottom }, { left: inset, top: y + 12 });
  let best = Infinity;
  let chosen = { left: right, top: bottom };
  for (const candidate of candidates) {
    const left = Math.min(right, Math.max(inset, candidate.left));
    const top = Math.min(bottom, Math.max(y + 12, candidate.top));
    const overlap = blockers.reduce((sum, rect) => sum
      + Math.max(0, Math.min(left + width, rect.right) - Math.max(left, rect.left))
      * Math.max(0, Math.min(top + height, rect.bottom) - Math.max(top, rect.top)), 0);
    const score = overlap * 100 + Math.abs(top - candidate.top) + Math.abs(left - candidate.left);
    if (score >= best) continue;
    best = score;
    chosen = { left, top };
    if (score === 0) break;
  }
  const left = `${chosen.left}px`;
  const top = `${chosen.top}px`;
  if (host.style.left !== left || host.style.top !== top) Object.assign(host.style, { left, top });
}

function show(notice: Notice): void {
  const { kind, anchor, avoid, actions = [], tone, value, highlight } = notice;
  const targets = new Set([anchor, avoid, highlight].filter((el): el is Element => el !== undefined));
  const visible = () => [...targets].every(el => el.isConnected && !el.closest('dialog:not([open])') && isVisible(el));
  if (!visible()) return;
  const previous = current?.notice;
  if (kind !== 'workflow' && previous?.kind === kind && previous.anchor === anchor && previous.avoid === avoid
    && previous.highlight === highlight && previous.message === notice.message && previous.tone === tone) return;
  if (previous && (kind !== 'workflow' || notice.automatic)) {
    const sameTarget = kind === 'workflow' && previous.kind === kind && anchor && anchor === previous.anchor && avoid === previous.avoid;
    const sliderUpdate = kind !== 'workflow' && previous.kind !== 'workflow';
    if (!sameTarget && !sliderUpdate && priority(previous) > priority(notice)) return;
  }
  clearCurrent();
  const controller = new AbortController();
  const { signal } = controller;
  const shownUrl = location.href;
  const image = kind === 'workflow' ? [...targets].find(el => el instanceof HTMLImageElement) : undefined;
  const revision = image && imageRevision(image);
  const host = document.createElement('div');
  const valid = () => {
    if (current?.notice !== notice) return false;
    if (host.isConnected && location.href === shownUrl && visible() && (!image || imageRevision(image) === revision)
      && (notice.isCurrent?.() ?? true)) return true;
    clearCurrent();
    return false;
  };
  host.dataset.localCaptchaStatus = 'true';
  host.dataset.presentation = notice.toast ? 'toast' : 'panel';
  host.dataset.statusKind = kind;
  if (anchor?.isConnected) host.dataset.anchor = 'candidate';
  Object.assign(host.style, { position: 'fixed', zIndex: '2147483000', pointerEvents: 'none', width: 'max-content', right: 'auto', bottom: 'auto' });
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style></style>
    <section class="panel" role="status" aria-live="polite" aria-atomic="true">
      <strong class="result-value" hidden></strong><span class="message"></span><span class="detail" hidden></span>
      <div class="actions"></div><button class="close" type="button">×</button>
    </section>`;
  shadow.querySelector('style')!.textContent = theme + styles;
  const panel = shadow.querySelector<HTMLElement>('.panel')!;
  const message = shadow.querySelector<HTMLElement>('.message')!;
  const result = shadow.querySelector<HTMLElement>('.result-value')!;
  const detail = shadow.querySelector<HTMLElement>('.detail')!;
  const controls = shadow.querySelector<HTMLElement>('.actions')!;
  const close = shadow.querySelector<HTMLButtonElement>('.close')!;
  panel.dataset.tone = tone;
  panel.dataset.statusKind = kind;
  panel.dataset.nonInteractive = String(!actions.length && (notice.toast || kind !== 'workflow' || tone === 'running'));
  message.textContent = notice.message;
  message.classList.toggle('sr-only', Boolean(value && notice.compact));
  if (kind === 'slider-user-active') {
    const explanation = document.createElement('span');
    explanation.className = 'sr-only';
    explanation.textContent = text.paused;
    message.setAttribute('aria-hidden', 'true');
    panel.append(explanation);
  }
  result.hidden = !value;
  result.textContent = value ?? '';
  close.hidden = Boolean(notice.toast || kind !== 'workflow' || tone === 'running');
  close.setAttribute('aria-label', text.close);
  const dismiss = () => {
    if (current?.notice !== notice) return;
    clearCurrent();
    notice.onDismiss?.();
  };
  close.addEventListener('click', dismiss);
  panel.addEventListener('keydown', (event) => { if (event.key === 'Escape') dismiss(); });

  let remaining = notice.timeout ?? 0;
  let started = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let hovering = false;
  const pause = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    remaining = Math.max(1, remaining - (Date.now() - started));
    timer = undefined;
  };
  const resume = () => {
    if (!remaining || busy || hovering || shadow.activeElement || timer !== undefined || current?.notice !== notice) return;
    started = Date.now();
    timer = setTimeout(() => { if (current?.notice === notice) clearCurrent(); }, remaining);
  };
  panel.addEventListener('pointerenter', () => { hovering = true; pause(); });
  panel.addEventListener('pointerleave', () => { hovering = false; resume(); schedule(); });
  panel.addEventListener('focusin', pause);
  panel.addEventListener('focusout', () => queueMicrotask(() => { resume(); schedule(); }));

  const ring = document.createElement('div');
  ring.className = 'target-highlight';
  ring.setAttribute('aria-hidden', 'true');
  if (kind === 'slider-user-active') ring.classList.add('slider-highlight');
  if (highlight?.isConnected) shadow.prepend(ring);
  const highlightTimer = kind === 'workflow' && highlight ? setTimeout(() => ring.remove(), 1600) : undefined;
  const update = () => {
    if (!host.isConnected) return;
    position(host, anchor, avoid, busy || hovering || Boolean(shadow.activeElement));
    if (ring.isConnected && highlight?.isConnected) {
      const rect = highlight.getBoundingClientRect();
      Object.assign(ring.style, { left: `${rect.left - 3}px`, top: `${rect.top - 3}px`, width: `${rect.width + 6}px`, height: `${rect.height + 6}px` });
    }
  };
  let frame: number | undefined;
  const schedule = () => {
    if (frame !== undefined || signal.aborted) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      if (valid()) update();
    });
  };
  const fail = (error: string) => {
    panel.dataset.tone = 'error';
    message.classList.add('sr-only');
    detail.hidden = false;
    detail.textContent = error;
    update();
  };
  for (const action of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `action ${action.kind ?? 'secondary'}`;
    button.textContent = action.label;
    button.addEventListener('click', async () => {
      if (busy || !valid()) return;
      busy = true;
      pause();
      button.setAttribute('aria-disabled', 'true');
      let succeeded: boolean;
      try { succeeded = await action.onClick(signal) !== false; } catch { succeeded = false; }
      if (!valid()) return;
      busy = false;
      button.removeAttribute('aria-disabled');
      if (!succeeded) {
        if (remaining) remaining = Math.max(remaining, 3200);
        fail(action.failureMessage ?? text.failed);
        resume();
      } else if (action.closeOnSuccess === false) {
        resume();
      } else {
        clearCurrent();
        if (action.successMessage) show({ message: action.successMessage, anchor, avoid, value, kind, tone: 'success', compact: action.successMessage !== text.copied, toast: true, timeout: 2200 });
      }
    });
    controls.append(button);
  }
  if (!actions.length) controls.remove();
  mountPageOverlay(host, anchor);
  if (notice.detail) fail(notice.detail);
  else update();
  const observer = new MutationObserver(() => { if (valid()) schedule(); });
  const resize = new ResizeObserver(schedule);
  resize.observe(host);
  const parents = new Set<Element>();
  for (const target of [host, ...targets]) {
    if (target !== host) parents.add(target);
    for (let el = target.parentElement; el; el = el.parentElement) parents.add(el);
  }
  for (const el of parents) {
    observer.observe(el, { childList: true, attributeFilter: ['hidden', 'open', 'class', 'style', 'src', 'srcset'] });
    resize.observe(el);
  }
  const retire = () => { if (current?.notice === notice) clearCurrent(); };
  image?.addEventListener('load', retire, { signal });
  if (kind === 'workflow') anchor?.addEventListener('input', event => { if (event.isTrusted) dismiss(); }, { signal, capture: true });
  globalThis.addEventListener('popstate', valid, { signal });
  globalThis.addEventListener('hashchange', valid, { signal });
  globalThis.addEventListener('pagehide', retire, { signal });
  globalThis.addEventListener('scroll', schedule, { capture: true, passive: true, signal });
  globalThis.addEventListener('resize', schedule, { signal });
  globalThis.visualViewport?.addEventListener('scroll', schedule, { signal });
  globalThis.visualViewport?.addEventListener('resize', schedule, { signal });
  const moved = (event: Event) => { if (event.target instanceof Element && parents.has(event.target)) schedule(); };
  document.addEventListener('transitionend', moved, { signal, capture: true });
  document.addEventListener('animationend', moved, { signal, capture: true });
  current = { notice, dispose() {
    observer.disconnect();
    resize.disconnect();
    controller.abort();
    if (frame !== undefined) cancelAnimationFrame(frame);
    clearTimeout(highlightTimer);
    clearTimeout(timer);
    host.remove();
  } };
  resume();
}

export function showRecognizing(anchor?: Element, stage: 'preparing' | 'recognizing' = 'recognizing'): () => void {
  const notice: Notice = { message: text[stage], anchor, kind: 'workflow', tone: 'running' };
  show(notice);
  return () => { if (current?.notice === notice) clearCurrent(); };
}

export function showWorkflowStatus(
  result: WorkflowResult, anchor?: Element, legacyConfirmOrOptions?: (() => void) | WorkflowStatusOptions, legacyCopyOutcome?: CopyOutcome,
): void {
  const options: WorkflowStatusOptions = typeof legacyConfirmOrOptions === 'function'
    ? { actions: [{ label: text.fill, kind: 'primary', onClick: legacyConfirmOrOptions, successMessage: text.filled }] }
    : legacyConfirmOrOptions ?? {};
  const base = { ...options, anchor, kind: 'workflow' as const };
  const value = 'displayText' in result ? result.displayText || result.fillValue : undefined;
  if (result.state === 'filled') {
    const message = result.previousValue !== undefined ? text.replaced : options.confirmed ? text.filled : text.automatic;
    show({ ...base, message, tone: 'success', value, compact: true, highlight: anchor, toast: true, timeout: options.actions?.length ? 5000 : 1500 });
  } else if (result.state === 'needs_confirmation') {
    const usable = Boolean(result.fillValue);
    show({ ...base, message: usable ? text.result : text.unreadable, tone: 'warning', value: usable ? value : undefined, compact: true, highlight: anchor });
  } else if (result.state === 'no_field') {
    const copy = options.copyOutcome ?? legacyCopyOutcome;
    const copied = copy === 'copied';
    const toast = copied && !options.actions?.length;
    show({ ...base, message: copied ? text.copied : text.noField, value, compact: !copied, tone: copied ? 'success' : 'neutral',
      detail: copy === 'failed' ? text.copyFailed : undefined, highlight: anchor, toast, timeout: toast ? 2200 : 0 });
  } else if (result.state === 'permission_denied') {
    show({ ...base, message: text.permission, tone: 'warning' });
  } else {
    const retryable = result.state === 'recognition_failed' || result.state === 'image_unavailable' || result.state === 'model_unavailable';
    const toast = !retryable && result.state !== 'ambiguous_image';
    const message = result.state === 'image_unavailable' && result.reason === 'viewport' ? text.viewport : text[result.state];
    show({ ...base, message, tone: retryable ? 'error' : 'neutral', toast, timeout: toast ? 3200 : 0 });
  }
}

interface SliderNoticeOptions {
  automatic?: boolean;
  targets?: ReturnType<typeof visibleSliderTargets>;
  openSettings?: () => Promise<boolean>;
}

export function showSliderStatus(result: SliderRunResult | { state: 'running' }, options: SliderNoticeOptions = {}): void {
  clearTimeout(pendingDrag);
  pendingDrag = undefined;
  const state = result.state;
  if (state === 'policy-blocked' || (options.automatic && (state === 'success' || (state === 'uncertain' && result.reason === 'challenge-disappeared')))) {
    clearSliderStatus();
    return;
  }
  const paused = state === 'user-active';
  const render = () => {
    const targets = options.targets ?? visibleSliderTargets();
    const actions: StatusAction[] = state === 'permission-denied' && options.openSettings
      ? [{ label: text.settings, kind: 'primary', onClick: options.openSettings, failureMessage: text.settingsFailed }] : [];
    const tone = state === 'running' || state === 'success' ? state : state === 'failed' ? 'error' : 'warning';
    const timeout = state === 'running' || paused ? 0 : state === 'success' ? 2400 : state === 'permission-denied' ? 5000 : 4000;
    show({ message: text.slider[state], tone, timeout, actions, kind: paused ? 'slider-user-active' : 'slider', toast: !paused,
      anchor: targets?.track ?? targets?.handle, avoid: targets?.image, highlight: paused ? targets?.handle : undefined });
  };
  if (state === 'running') pendingDrag = setTimeout(render, 300);
  else render();
}

export function clearSliderUserActivityStatus(): void {
  if (current?.notice.kind === 'slider-user-active') clearCurrent();
}

export function clearSliderStatus(): void {
  clearTimeout(pendingDrag);
  pendingDrag = undefined;
  if (current?.notice.kind !== 'workflow') clearCurrent();
}

export function clearWorkflowStatus(anchor?: Element): void {
  if (current?.notice.kind === 'workflow' && (!anchor || anchor === current.notice.anchor || anchor === current.notice.avoid)) clearCurrent();
}
