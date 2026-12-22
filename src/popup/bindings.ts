import { bindingScope, isBindingKind, type BindingKind } from '../platform/binding-store';
import { isBindingFailureReason, type BindingDiagnostic } from '../platform/binding-diagnostics';
import { originsForPage } from '../platform/permissions';
import { createTranslator, type Translator, type UiLocale } from '../platform/i18n';
import type { PopupControllerAdapter } from './controller';

/** A document the binding picker can target: the tab page, or a frame inside it. A frame appears before its origin is granted. */
interface PopupFrame {
  url: string;
  granted: boolean;
  frameId?: number;
}

type PageKind = 'text' | 'slider' | 'none';

function frameLabel(frame: PopupFrame, t: Translator): string {
  if (frame.frameId === 0) return t('bindingFramePage');
  return frame.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

function isReply(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function savedBindingKinds(reply: unknown, scope: string): Set<BindingKind> | undefined {
  if (!isReply(reply) || reply.ok !== true || reply.scope !== scope || !Array.isArray(reply.bindings)) return;
  const kinds = new Set<BindingKind>();
  for (const item of reply.bindings) {
    if (!isReply(item) || !isBindingKind(item.kind)) return;
    kinds.add(item.kind);
  }
  return kinds;
}

function bindingStatus(state: unknown, t: Translator): string {
  switch (state) {
    case 'ready': return t('bindingReady');
    case 'waiting': return t('bindingWaiting');
    case 'ambiguous': return t('bindingAmbiguous');
    case 'unsupported': return t('bindingUnsupported');
    default: return t('bindingUnknown');
  }
}

function startFailure(reason: BindingDiagnostic['reason'], t: Translator): string {
  switch (reason) {
    case 'site-access-not-granted': return t('bindingDenied');
    case 'page-changed': return t('bindingPageChanged');
    case 'frame-unavailable': return t('bindingFrameMissing');
    case 'operation-in-progress': return t('bindingBusy');
    case 'content-unavailable':
    case 'bindings-not-ready': return t('bindingNotReady');
    default: return t('bindingStartFailed');
  }
}

function defaultHint(kind: BindingKind, t: Translator): string {
  return t(kind === 'slider' ? 'bindingSliderHint' : 'bindingTextHint');
}

export function bindingControls(locale: UiLocale, sliderSupported: boolean): string {
  const t = createTranslator(locale);
  const kinds: BindingKind[] = sliderSupported ? ['text', 'slider'] : ['text'];
  return `<details class="binding-controls" data-binding-help><summary data-binding-summary>${t('bindingChoose')}</summary>
    <div class="binding-content"><p>${t('bindingOpen')}</p>
      <label class="binding-frame" data-frame-picker hidden><span>${t('bindingFrameLabel')}</span><select data-binding-frame></select></label>
      ${kinds.map((kind) => `<section class="binding-choice" data-binding-controls="${kind}">
        <div><strong>${t(kind === 'text' ? 'bindingText' : 'bindingSlider')}</strong><button type="button" data-remove-binding="${kind}" hidden>${t('bindingRemove')}</button></div>
        <p data-binding-status="${kind}" role="status">${defaultHint(kind, t)}</p>
        <button type="button" data-bind="${kind}" disabled>${t('bindingStart')}</button></section>`).join('')}
    </div></details>`;
}

export function startPopupBindings(root: HTMLElement, adapter: PopupControllerAdapter, locale: UiLocale, closePopup: () => void, sliderSupported: boolean): void {
  const t = createTranslator(locale);
  const kinds: BindingKind[] = sliderSupported ? ['text', 'slider'] : ['text'];
  const picker = root.querySelector<HTMLElement>('[data-frame-picker]');
  const pickerSelect = root.querySelector<HTMLSelectElement>('[data-binding-frame]');
  const controls = kinds.map((kind) => ({
    kind,
    button: root.querySelector<HTMLButtonElement>(`[data-bind="${kind}"]`)!,
    remove: root.querySelector<HTMLButtonElement>(`[data-remove-binding="${kind}"]`)!,
    status: root.querySelector<HTMLElement>(`[data-binding-status="${kind}"]`)!,
  }));
  const summary = root.querySelector('[data-binding-summary]')!;
  let canStart = false;
  const setBusy = (busy: boolean) => {
    if (pickerSelect) pickerSelect.disabled = busy;
    for (const { button, remove } of controls) {
      button.disabled = busy || !canStart;
      remove.disabled = busy;
    }
  };
  let tabId: number | undefined;
  let pageUrl: string | undefined;
  let frames: PopupFrame[] = [];
  let selected: PopupFrame | undefined;
  let userChoseFrame = false;

  const frameOptions = (frame: PopupFrame) => frame.frameId === undefined || frame.frameId === 0 ? undefined : { frameId: frame.frameId };
  const sendToFrame = (frame: PopupFrame, message: unknown): Promise<unknown> => adapter.tabs.sendMessage?.(tabId!, message, frameOptions(frame)) ?? Promise.resolve(undefined);

  const renderFrames = (): void => {
    if (picker === null || pickerSelect === null) return;
    picker.hidden = frames.length < 2;
    pickerSelect.textContent = '';
    for (const [index, frame] of frames.entries()) {
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = frame.granted ? frameLabel(frame, t) : `${frameLabel(frame, t)} · ${t('bindingFrameNeedsAccess')}`;
      pickerSelect.append(option);
    }
    pickerSelect.value = String(Math.max(0, selected === undefined ? 0 : frames.indexOf(selected)));
  };

  const frameKind = async (frame: PopupFrame): Promise<PageKind | undefined> => {
    const value = await sendToFrame(frame, { type: 'captcha:page-context' }).catch(() => undefined);
    if (!isReply(value)) return undefined;
    const kind = value.kind;
    return kind === 'text' || kind === 'slider' || kind === 'none' ? kind : undefined;
  };

  const loadFrames = async (id: number, topUrl: string): Promise<void> => {
    const targets = adapter.scripting?.frameTargets === undefined ? undefined : await adapter.scripting.frameTargets(id).catch(() => undefined);
    const accessible: PopupFrame[] = targets === undefined ? [{ frameId: 0, url: topUrl, granted: false }] : [
      ...(targets.some((target) => target.frameId === 0) ? [] : [{ frameId: 0, url: topUrl, granted: true }]),
      ...targets.flatMap((target) => typeof target.frameId === 'number' && typeof target.url === 'string' ? [{ frameId: target.frameId, url: target.url, granted: true }] : []),
    ];
    const known = accessible.map((frame) => frame.url);
    const origins = targets === undefined ? [] : await adapter.scripting?.frameOrigins?.(id).catch(() => []) ?? [];
    frames = [...accessible, ...origins.flatMap((origin) => known.some((url) => url === origin || url.startsWith(`${origin}/`)) ? [] : [{ url: origin, granted: false }])];
    if (userChoseFrame && selected !== undefined) selected = frames.find((frame) => frame.frameId !== undefined && frame.frameId === selected!.frameId) ?? frames[0];
    else selected = await preferredFrame();
    renderFrames();
  };

  const preferredFrame = async (): Promise<PopupFrame | undefined> => {
    if (!userChoseFrame && frames.length > 1) {
      for (const frame of frames) {
        if (!frame.granted || (await frameKind(frame)) === 'none') continue;
        return frame;
      }
    }
    return frames.find((frame) => frame.frameId === 0) ?? frames[0];
  };

  const refreshKinds = async (): Promise<void> => {
    const frame = selected;
    canStart = false;
    summary.textContent = t('bindingChoose');
    for (const control of controls) {
      control.button.disabled = true;
      control.button.textContent = t('bindingStart');
      control.remove.hidden = true;
      control.status.textContent = '';
    }
    let scope: string | undefined;
    try {
      if (frame?.granted) scope = bindingScope(frame.url);
    } catch {
      for (const control of controls) control.status.textContent = t('bindingWebsite');
      return;
    }
    const saved = scope === undefined ? new Set<BindingKind>()
      : savedBindingKinds(await adapter.runtime.sendMessage({ type: 'captcha:get-bindings', scope }).catch(() => undefined), scope);
    if (frame !== selected) return;
    if (!saved) {
      summary.textContent = t('bindingLoadFailed');
      for (const control of controls) control.status.textContent = t('bindingLoadFailed');
      return;
    }
    const state = frame && saved.size > 0
      ? await sendToFrame(frame, { type: 'captcha:binding-status' }).catch(() => undefined)
      : undefined;
    if (frame !== selected) return;
    canStart = frame !== undefined;
    summary.textContent = t(kinds.some(kind => saved.has(kind)) ? 'bindingSaved' : 'bindingChoose');
    for (const control of controls) {
      const bound = saved.has(control.kind);
      control.button.disabled = !canStart || pickerSelect?.disabled === true;
      control.button.textContent = t(bound ? 'bindingRebind' : 'bindingStart');
      control.remove.hidden = !bound;
      control.status.textContent = bound ? bindingStatus(isReply(state) ? state[control.kind] : undefined, t) : defaultHint(control.kind, t);
    }
  };

  const refresh = async (expected?: { tabId: number; pageUrl: string }): Promise<boolean> => {
    const [tab] = await adapter.tabs.query({ active: true, currentWindow: true });
    if (typeof tab?.url !== 'string' || typeof tab.id !== 'number') return false;
    if (expected !== undefined && (tab.id !== expected.tabId || tab.url !== expected.pageUrl)) return false;
    tabId = tab.id;
    pageUrl = tab.url;
    await loadFrames(tab.id, tab.url);
    if (!expected) await refreshKinds();
    return true;
  };

  pickerSelect?.addEventListener('change', () => {
    const frame = frames[Number(pickerSelect.value)];
    if (frame === undefined) return;
    userChoseFrame = true;
    // A second visit to the same option must reject the first visit's late reply.
    selected = { ...frame };
    void refreshKinds();
  });

  void refresh().catch(() => false).then((loaded) => {
    if (loaded) return;
    for (const control of controls) {
      control.button.disabled = true;
      control.status.textContent = t('bindingWebsite');
    }
  });

  for (const control of controls) {
    control.button.addEventListener('click', () => {
      if (tabId === undefined || pageUrl === undefined || selected === undefined) return;
      const expected = { tabId, pageUrl };
      const chosen = selected;
      setBusy(true);
      const attemptId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      let reason: BindingDiagnostic['reason'] = 'site-access-not-granted';
      void (async () => {
        try {
          if (chosen.frameId === undefined && !await adapter.permissions.request({ origins: [...originsForPage(chosen.url)] })) throw new Error('Permission denied');
          reason = 'page-changed';
          if (!await refresh(expected)) throw new Error('Page changed');
          const matches = chosen.frameId === undefined
            ? frames.filter((frame) => frame.frameId !== undefined && frame.frameId !== 0 && frame.url.startsWith(chosen.url))
            : frames.filter((frame) => frame.frameId === chosen.frameId);
          const frame = matches[0];
          reason = 'frame-unavailable';
          if (frame === undefined || frame.frameId === undefined) {
            await refreshKinds();
            throw new Error('Frame unavailable');
          }
          selected = frame;
          renderFrames();
          await refreshKinds();
          if (!canStart) return;
          if (matches.length > 1) {
            userChoseFrame = true;
            control.status.textContent = t('bindingFrameAgain');
            return;
          }
          reason = 'content-unavailable';
          const ready = await sendToFrame(frame, { type: 'captcha:ping' }).catch(() => undefined);
          if (!isReply(ready) || ready.ok !== true) {
            if (!adapter.scripting) throw new Error('Content unavailable');
            await adapter.scripting.executeScript({ target: frame.frameId === 0 ? { tabId: expected.tabId } : { tabId: expected.tabId, frameIds: [frame.frameId] }, files: ['content-scripts/content.js'] });
          }
          reason = 'picker-unavailable';
          const result = await sendToFrame(frame, { type: 'captcha:begin-binding', kind: control.kind, scope: bindingScope(frame.url), attemptId });
          if (!isReply(result) || result.started !== true) {
            if (isReply(result) && isBindingFailureReason(result.reason)) reason = result.reason;
            throw new Error('Picker unavailable');
          }
          closePopup();
        } catch {
          control.status.textContent = startFailure(reason, t);
          if (reason !== 'page-changed' && reason !== 'frame-unavailable') control.button.textContent = t('popupRetry');
          void adapter.runtime.sendMessage({ type: 'captcha:record-binding', diagnostic: { attemptId, kind: control.kind, step: 'intro', event: 'failed', reason } }).catch(() => undefined);
        } finally {
          setBusy(false);
        }
      })();
    });
    control.remove.addEventListener('click', () => {
      if (selected === undefined || control.remove.hidden) return;
      setBusy(true);
      void adapter.runtime.sendMessage({ type: 'captcha:remove-binding', scope: bindingScope(selected.url), kind: control.kind }).then(async (result) => {
        if (!isReply(result) || result.ok !== true) throw new Error('Removal failed');
        await refreshKinds();
      }).catch(() => { control.status.textContent = t('bindingRemoveFailed'); }).finally(() => setBusy(false));
    });
  }
}
