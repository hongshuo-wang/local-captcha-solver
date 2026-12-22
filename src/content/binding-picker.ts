import { bindingScope, type BindingKind, type CaptchaBinding } from '../platform/binding-store';
import { bindingPicker, type UiLocale } from '../platform/i18n';
import { isEligibleField } from './field-fill';
import { bindingTargetDiagnostic, inferSliderTrack, inspectBindingTarget, selectorForBinding, textBindingImageTarget } from './binding-targets';
import { isBindingFailureReason, type BindingDiagnostic, type BindingTargetDiagnostic } from '../platform/binding-diagnostics';
import { mountPageOverlay } from './page-overlay';
import theme from '../ui/theme.css?raw';

export type BindingValidation = 'ok' | 'changed' | 'unsupported';

export function startBindingPicker(options: {
  kind: BindingKind;
  locale: UiLocale;
  attemptId?: string;
  validate(binding: CaptchaBinding): Promise<BindingValidation>;
  save(binding: CaptchaBinding): Promise<void>;
  onFinish(binding?: CaptchaBinding): void;
  record?(diagnostic: BindingDiagnostic): void;
}): () => void {
  const text = bindingPicker[options.locale];
  const scope = bindingScope(location.href);
  const steps = options.kind === 'text' ? ['image', 'field'] as const : ['image', 'handle', 'track'] as const;
  const selected: { element: Element; selector: string }[] = [];
  let inferredTrack = false;
  let candidate: Element | undefined;
  let saving: false | 'validating' | 'writing' = false;
  let closed: { reason: BindingDiagnostic['reason'] } | undefined;
  const attemptId = options.attemptId ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const record = (event: BindingDiagnostic['event'], reason?: BindingDiagnostic['reason'], target?: BindingTargetDiagnostic) => {
    try {
      options.record?.({ ...target, attemptId, kind: options.kind, step: steps[selected.length] ?? 'confirm', event, ...(reason ? { reason } : {}) });
    } catch { /* Recording must not interrupt target selection. */ }
  };
  let removalObserver: MutationObserver | undefined;
  let modal: HTMLDialogElement | null = null;
  const host = document.createElement('div');
  host.setAttribute('data-local-captcha-binding', '');
  host.style.cssText = 'all:initial;position:fixed;inset:0;width:100%;height:100%;margin:0;padding:0;border:0;background:transparent;pointer-events:none;z-index:2147483647';
  const shadow = host.attachShadow({ mode: 'open' });
  const targetLabels = options.kind === 'text' ? text.labels.slice(0, 2) : text.labels.slice(2);
  shadow.innerHTML = `<style>
    *{box-sizing:border-box}[hidden]{display:none!important}
    section{position:fixed;right:12px;bottom:12px;display:flex;align-items:center;gap:4px;width:max-content;max-width:calc(100vw - 24px);padding:4px;white-space:nowrap;font:500 13px/1.3 var(--ch-font);color:var(--ch-text);background:var(--ch-surface);border:1px solid var(--ch-line);border-radius:9px;box-shadow:var(--ch-shadow);pointer-events:auto}
    section[data-corner=top]{bottom:auto;top:12px}
    header{display:flex;align-items:center;gap:8px;min-width:0;min-height:28px;padding:0 6px;cursor:grab;touch-action:none;user-select:none}
    header::before{content:'';width:10px;height:15px;flex:none;background:radial-gradient(circle,var(--ch-muted) 1px,transparent 1.4px) 0 0/5px 5px}
    section[data-dragging] header{cursor:grabbing}
    [data-progress]{color:var(--ch-accent);font-size:12px;font-weight:650;font-variant-numeric:tabular-nums}
    [data-instruction],[data-error]{overflow:hidden;text-overflow:ellipsis}
    [data-error]{color:var(--ch-danger)}[data-error]:empty{display:none}
    .sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
    button{display:grid;place-items:center;flex:none;min-width:28px;min-height:28px;padding:0 7px;cursor:pointer;font:600 12px/1.25 var(--ch-font);color:var(--ch-muted);background:transparent;border:0;border-radius:5px}
    button:hover:not(:disabled){background:var(--ch-soft);color:var(--ch-text)}button:focus-visible{outline:2px solid var(--ch-accent);outline-offset:0}button:disabled{opacity:.55;cursor:default}
    button[data-save]{background:var(--ch-accent);color:var(--ch-on-accent);padding:0 10px}button[data-save]:hover:not(:disabled){background:var(--ch-accent-hover);color:var(--ch-on-accent)}
    svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
    [data-back] svg,[data-cancel] svg,[data-short]{display:none}
    .outline{position:fixed;border:2px solid var(--ch-accent);border-radius:6px;pointer-events:none}.hover{border-style:dashed;background:color-mix(in srgb,var(--ch-accent) 8%,transparent)}.target-label{font-family:var(--ch-font);position:absolute;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis;left:-2px;bottom:calc(100% + 5px);padding:2px 7px;border-radius:5px;color:var(--ch-on-accent);background:var(--ch-accent);font-size:11.5px;font-weight:600;white-space:nowrap}
    @media(max-width:520px){section{right:8px;bottom:8px;max-width:calc(100vw - 16px);gap:2px}section[data-corner=top]{top:8px}header{gap:5px;padding:0 4px}button{padding:0;min-width:32px;min-height:34px}[data-back] svg,[data-cancel] svg,[data-short]{display:block}[data-full]{display:none}}
    @media(max-width:360px){header::before{display:none}header{font-size:12px}button[data-save]{padding:0 6px}}
    @media(max-width:315px){section:has([data-save]:not([hidden])) [data-progress]{display:none}button{min-width:28px}}
  </style><div data-outlines></div><section role="dialog">
    <header role="status" aria-atomic="true"><span data-progress></span><span data-instruction></span><span data-error role="alert"></span></header>
    <button type="button" data-move><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12M4 6l4-4 4 4M4 10l4 4 4-4"/></svg></button>
    <button type="button" data-back><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M14 8H2m5-5L2 8l5 5"/></svg><span data-full></span></button>
    <button type="button" data-save><span data-full></span><span data-short></span></button>
    <button type="button" data-cancel><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M3 13L13 3"/></svg><span data-full></span></button>
  </section>`;
  shadow.querySelector('style')!.prepend(theme);
  const progress = shadow.querySelector<HTMLElement>('[data-progress]')!;
  const instruction = shadow.querySelector<HTMLElement>('[data-instruction]')!;
  const error = shadow.querySelector<HTMLElement>('[data-error]')!;
  const outlines = shadow.querySelector<HTMLElement>('[data-outlines]')!;
  const back = shadow.querySelector<HTMLButtonElement>('[data-back]')!;
  const save = shadow.querySelector<HTMLButtonElement>('[data-save]')!;
  const cancel = shadow.querySelector<HTMLButtonElement>('[data-cancel]')!;
  const moveButton = shadow.querySelector<HTMLButtonElement>('[data-move]')!;
  const panel = shadow.querySelector<HTMLElement>('section')!;
  const header = shadow.querySelector<HTMLElement>('header')!;
  panel.setAttribute('aria-label', options.kind === 'text' ? text.title : text.sliderTitle);
  header.title = text.dragHint;
  for (const [button, label] of [[moveButton, text.move], [back, text.back], [cancel, text.cancel]] as const) {
    button.title = label;
    button.setAttribute('aria-label', label);
    const caption = button.querySelector('[data-full]');
    if (caption) caption.textContent = label;
  }
  /** Places the panel at a viewport point, clamped so it always stays reachable. */
  const place = (left: number, top: number): void => {
    const rect = panel.getBoundingClientRect();
    panel.style.left = `${Math.min(Math.max(0, left), Math.max(0, innerWidth - rect.width))}px`;
    panel.style.top = `${Math.min(Math.max(0, top), Math.max(0, innerHeight - rect.height))}px`;
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
    panel.style.transform = 'none';
  };
  const backToCorner = (): void => {
    for (const property of ['left', 'top', 'right', 'bottom', 'transform']) panel.style.removeProperty(property);
  };
  let drag: { pointerId: number; dx: number; dy: number } | undefined;
  const endDrag = (event: PointerEvent): void => {
    if (drag === undefined || event.pointerId !== drag.pointerId) return;
    drag = undefined;
    delete panel.dataset.dragging;
    if (typeof header.hasPointerCapture === 'function' && header.hasPointerCapture(event.pointerId)) header.releasePointerCapture(event.pointerId);
  };
  header.addEventListener('pointerdown', (event: PointerEvent) => {
    const target = event.target;
    if (event.button !== 0 || (target instanceof Element && target.closest('button') !== null)) return;
    const rect = panel.getBoundingClientRect();
    drag = { pointerId: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    panel.dataset.dragging = '';
    if (typeof header.setPointerCapture === 'function') header.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  header.addEventListener('pointermove', (event: PointerEvent) => {
    if (drag === undefined || event.pointerId !== drag.pointerId) return;
    place(event.clientX - drag.dx, event.clientY - drag.dy);
  });
  header.addEventListener('pointerup', endDrag);
  header.addEventListener('pointercancel', endDrag);
  const paint = () => {
    outlines.replaceChildren();
    for (const element of [...selected.map((item) => item.element), ...(candidate ? [candidate] : [])]) {
      if (!element.isConnected) continue;
      const rect = element.getBoundingClientRect();
      const outline = document.createElement('div');
      outline.className = `outline${element === candidate ? ' hover' : ''}`;
      Object.assign(outline.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      const label = document.createElement('span');
      label.className = 'target-label';
      label.textContent = targetLabels[element === candidate ? selected.length : selected.findIndex((item) => item.element === element)] ?? '';
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || rect.right + 140 > innerWidth) Object.assign(label.style, { left: 'auto', right: '-2px' });
      if (rect.top < 30) Object.assign(label.style, { bottom: 'auto', top: 'calc(100% + 6px)' });
      outline.append(label);
      outlines.append(outline);
    }
  };
  const onResize = (): void => {
    paint();
    if (panel.style.left === '') return;
    const rect = panel.getBoundingClientRect();
    place(rect.left, rect.top);
  };
  type PickerError = readonly [message: string, detail: string];
  const render = (problem?: PickerError) => {
    const step = steps[selected.length];
    const label = step === undefined ? text.ready : step === 'image' && options.kind === 'slider' ? text.puzzle : text[step];
    const help = step === undefined ? text.scope : text.hint;
    progress.textContent = `${Math.min(selected.length + 1, steps.length)}/${steps.length}`;
    instruction.textContent = label;
    instruction.title = `${label} · ${help}`;
    instruction.hidden = !!problem;
    panel.setAttribute('aria-description', help);
    error.replaceChildren();
    if (problem) {
      const detail = document.createElement('span');
      detail.className = 'sr-only';
      detail.textContent = ` ${label} · ${problem[1]} ${text.diagnostics}`;
      error.append(problem[0], detail);
      error.title = error.textContent;
    } else error.removeAttribute('title');
    back.hidden = selected.length === 0;
    back.disabled = selected.length === 0 || !!saving;
    cancel.disabled = !!saving;
    save.hidden = step !== undefined;
    save.disabled = !!saving;
    const saveStatus = saving ? text.saving : problem === text.failed ? text.retry : undefined;
    save.title = saveStatus ?? text.save;
    save.setAttribute('aria-label', save.title);
    save.querySelector('[data-full]')!.textContent = save.title;
    save.querySelector('[data-short]')!.textContent = saveStatus ?? text.shortSave;
    onResize();
  };
  const targetFor = (event: Event): Element | undefined => {
    if (saving || event.composedPath().includes(host)) return undefined;
    if (selected.length === steps.length && !(options.kind === 'slider' && inferredTrack)) return undefined;
    const target = event.composedPath().find((node): node is Element => node instanceof Element);
    if (!target || target.getRootNode() !== document || target.closest('[data-local-captcha-status]')) return undefined;
    const step = steps[selected.length] ?? 'track';
    if (step === 'field') {
      const field = target.closest('input,textarea');
      return (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && isEligibleField(field) ? field : undefined;
    }
    if (step === 'image') {
      if (options.kind === 'text') return textBindingImageTarget(target, event);
      for (let element: Element | null = target; element && element !== document.body; element = element.parentElement) {
        if (options.kind === 'slider') {
          const rect = element.getBoundingClientRect();
          const raster = element instanceof HTMLImageElement
            || element instanceof HTMLCanvasElement
            || getComputedStyle(element).backgroundImage.includes('url(')
            || element.querySelector('img,canvas,[style*="background"]') !== null
            || [...element.querySelectorAll('*')].some((child) => getComputedStyle(child).backgroundImage.includes('url('));
          if (raster && rect.width >= 160 && rect.height >= 80 && rect.width <= 600 && rect.height <= 400) {
            const parent = element.parentElement;
            const parentRect = parent?.getBoundingClientRect();
            const layered = parent && parentRect && Math.abs(parentRect.width - rect.width) <= 2 && Math.abs(parentRect.height - rect.height) <= 2 && parent.querySelectorAll('img,canvas').length > 1;
            return layered ? parent : element;
          }
        }
      }
      return undefined;
    }
    if (step === 'track') {
      const handle = selected[1]!.element;
      for (let element: Element | null = target; element && element !== document.body; element = element.parentElement) {
        if (element !== handle && element.contains(handle)) return element;
      }
      return undefined;
    }
    let semanticControl: Element | undefined;
    let semanticArea = 0;
    let sizedControl: Element | undefined;
    for (let element: Element | null = target; element && element !== document.body; element = element.parentElement) {
      if (element.matches('[role="slider"],button,[draggable="true"],[data-slider-handle]')) return element;
      const value = `${element.id} ${element.className} ${element.getAttribute('aria-label') ?? ''}`;
      const rect = element.getBoundingClientRect();
      if (rect.width >= 18 && rect.width <= 100 && rect.height >= 18 && rect.height <= 100 && rect.width / rect.height >= .45 && rect.width / rect.height <= 2.2) {
        sizedControl ??= element;
        if (/(^|[-_\s])(slider|slide|drag|handle|thumb|btn|knob|move)([-_\s]|$)|geetest_btn|tc-slider/i.test(value) && rect.width * rect.height > semanticArea) {
          semanticControl = element;
          semanticArea = rect.width * rect.height;
        }
      }
    }
    return semanticControl ?? sizedControl ?? target;
  };
  const move = (event: Event) => {
    candidate = targetFor(event);
    if (candidate && panel.style.left === '') {
      const candidateRect = candidate.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      const overlaps = candidateRect.left < panelRect.right && candidateRect.right > panelRect.left && candidateRect.top < panelRect.bottom && candidateRect.bottom > panelRect.top;
      if (overlaps) panel.dataset.corner = panel.dataset.corner === 'top' ? 'bottom' : 'top';
    }
    paint();
  };
  const intercept = (event: Event) => {
    if (event.composedPath().includes(host) || saving) return;
    if (selected.length === steps.length && !(options.kind === 'slider' && inferredTrack)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type !== 'click') return;
    const element = targetFor(event);
    if (!element) {
      if (selected.length === steps.length) return;
      const clicked = event.composedPath().find((node): node is Element => node instanceof Element);
      record('rejected', 'ineligible-target', clicked ? bindingTargetDiagnostic(clicked) : undefined);
      render(text.invalid);
      return;
    }
    const { selector, diagnostic } = inspectBindingTarget(element);
    if (!selector) {
      if (selected.length === steps.length) return;
      record('rejected', 'selector-unavailable', diagnostic);
      render(text.unstable);
      return;
    }
    if (options.kind === 'slider' && selected.length === steps.length && inferredTrack) {
      selected[2] = { element, selector };
      inferredTrack = false;
      candidate = undefined;
      render();
      save.focus({ preventScroll: true });
      return;
    }
    record('selected', undefined, diagnostic);
    selected.push({ element, selector });
    if (options.kind === 'slider' && selected.length === 2) {
      const autoTrack = inferSliderTrack(selected[0]!.element, element);
      if (autoTrack !== undefined) {
        record('selected', undefined, autoTrack.diagnostic);
        selected.push({ element: autoTrack.element, selector: autoTrack.selector });
        inferredTrack = true;
      }
    }
    candidate = undefined;
    render();
    if (selected.length === steps.length) save.focus({ preventScroll: true });
  };
  const finish = (binding?: CaptchaBinding, reason: BindingDiagnostic['reason'] = 'interrupted') => {
    if (closed) return;
    closed = { reason };
    // A dispatched write can still commit after the overlay disappears.
    if (!binding && saving !== 'writing') record('cancelled', reason);
    removalObserver?.disconnect();
    modal?.removeEventListener('close', onDialogClose);
    window.removeEventListener('pagehide', onDialogClose);
    window.removeEventListener('mousemove', move, true);
    window.removeEventListener('scroll', paint, true);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', keydown, true);
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) window.removeEventListener(type, intercept, true);
    host.remove();
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    options.onFinish(binding);
  };
  const keydown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !saving && selected.length === steps.length) {
      if (event.composedPath().includes(panel) && !event.composedPath().includes(save)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      save.click();
      return;
    }
    if (event.key !== 'Escape' || saving) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    finish(undefined, 'escape');
  };
  const onDialogClose = () => finish(undefined, 'page-closed');
  const previousFocus = document.activeElement;
  moveButton.addEventListener('click', () => {
    backToCorner();
    panel.dataset.corner = panel.dataset.corner === 'top' ? 'bottom' : 'top';
  });
  back.addEventListener('click', () => {
    if (closed || saving) return;
    if (options.kind === 'slider' && selected.length === 3 && inferredTrack) {
      selected.pop();
      inferredTrack = false;
    }
    selected.pop();
    candidate = undefined;
    record('back');
    render();
  });
  cancel.addEventListener('click', () => finish(undefined, 'cancel'));
  const selectionChange = () => scope !== bindingScope(location.href) ? 'page-changed'
    : selected.some(({ element, selector }) => !element.isConnected || selectorForBinding(element) !== selector) ? 'target-changed'
      : undefined;
  const saveSelection = async () => {
    saving = 'validating';
    let problem: PickerError | undefined;
    render();
    const binding: CaptchaBinding = options.kind === 'text'
      ? { kind: 'text', scope, image: selected[0]!.selector, field: selected[1]!.selector }
      : { kind: 'slider', scope, image: selected[0]!.selector, handle: selected[1]!.selector, track: selected[2]!.selector };
    try {
      const changed = selectionChange();
      const validation = changed ? 'changed' : await options.validate(binding);
      if (closed) return;
      if (!host.isConnected || (modal && !modal.open)) return onDialogClose();
      const reason = changed ?? selectionChange() ?? (validation === 'unsupported' ? 'unsupported-structure' : validation === 'changed' ? 'validation-failed' : undefined);
      if (reason) {
        record('failed', reason);
        problem = reason === 'unsupported-structure' ? text.unsupported : text.changed;
        return;
      }
      saving = 'writing';
      await options.save(binding);
    } catch (failure) {
      if (closed && saving !== 'writing') return;
      const fallback = saving === 'writing' ? 'save-failed' : 'validation-failed';
      record('failed', failure instanceof Error && isBindingFailureReason(failure.message) ? failure.message : fallback);
      if (closed) return record('cancelled', closed.reason);
      problem = text.failed;
      return;
    } finally {
      saving = false;
      if (!closed) render(problem);
    }
    record('saved');
    finish(binding);
  };
  save.addEventListener('click', () => {
    if (!closed && !saving && selected.length === steps.length) void saveSelection();
  });
  mountPageOverlay(host);
  modal = host.closest('dialog');
  modal?.addEventListener('close', onDialogClose);
  window.addEventListener('pagehide', onDialogClose);
  removalObserver = new MutationObserver(() => { if (!host.isConnected) finish(undefined, 'page-closed'); });
  removalObserver.observe(document.documentElement, { subtree: true, childList: true });
  window.addEventListener('mousemove', move, true);
  window.addEventListener('scroll', paint, true);
  window.addEventListener('resize', onResize);
  window.addEventListener('keydown', keydown, true);
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) window.addEventListener(type, intercept, true);
  record('started');
  render();
  cancel.focus({ preventScroll: true });
  return () => finish();
}
