import { describe, expect, it, vi } from 'vitest';

import { createPopupView, formatDiagnosticSnapshot, startPopup } from '../../entrypoints/popup/main';
import type { ModelStatusSnapshot } from '../../src/background/model-status';
import type { PopupControllerAdapter } from '../../src/popup/controller';

describe('popup view', () => {
  it('renders product identity, current-site controls, model state, and a settings command', () => {
    const root = document.createElement('main');
    document.body.append(root);
    const view = createPopupView(root);
    expect(root.textContent).toContain('Captcha Helper');
    expect(root.querySelector('[data-open-updates]')?.getAttribute('aria-label')).toBe('新功能');
    expect(root.textContent).toContain('当前网站');
    expect(root.querySelector<HTMLDetailsElement>('[data-binding-help]')?.open).toBe(false);
    expect(view.recognizeButton.textContent).toBe('识别当前页');
    expect(root.querySelector('header [data-open-updates]')?.textContent).toBe('新功能');
    expect(root.querySelector('[data-binding-summary]')?.textContent).toBe('手动绑定');
    expect(view.checkbox.closest('details')).toBeNull();
    expect(view.checkbox.closest('label')?.textContent).toBe('自动识别此网站');
    expect(root.querySelector('[data-open-settings]')?.getAttribute('aria-label')).toBe('设置');
    expect(root.textContent).not.toContain('自动复制');
    expect(root.querySelector<HTMLImageElement>('.brand-mark')?.src).toContain('/icons/icon-48.png');
    expect(view.checkbox.type).toBe('checkbox');
    expect(view.modeSelect.value).toBe('auto');
    expect(view.modeSelect.options).toHaveLength(5);
    expect(root.querySelector('[data-popup-status]')?.getAttribute('role')).toBe('status');
    root.remove();
  });

  it('groups secondary actions under More and returns focus to its summary on Escape', () => {
    const root = document.createElement('main');
    document.body.append(root);
    const view = createPopupView(root, 'en');
    const details = root.querySelector<HTMLDetailsElement>('[data-page-options]')!;
    expect(root.lang).toBe('en');
    const summary = details.querySelector('summary')!;
    expect(summary.getAttribute('aria-label')).toBe('More');
    expect(details.open).toBe(false);
    expect(details.contains(view.sliderCheckbox)).toBe(true);
    expect(details.contains(view.modeSelect)).toBe(true);
    expect(details.querySelector('[data-open-history]')?.getAttribute('href')).toBe('onboarding.html?flow=history');
    expect(details.querySelector('[data-open-support]')?.getAttribute('href')).toBe('support.html');
    expect(details.contains(view.modelRetry)).toBe(false);
    summary.click();
    expect(details.open).toBe(true);
    view.modeSelect.focus();
    view.modeSelect.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    root.remove();
  });

  it('chooses one primary action from the page context and reveals binding on demand', () => {
    const root = document.createElement('main');
    const view = createPopupView(root);
    view.render({ hostname: 'portal.example.test', accessMode: 'selected', checked: true, disabled: false, accessGranted: true, recognitionAvailable: true, status: 'Ready' });
    view.showContext('text');
    expect(root.querySelector<HTMLElement>('[data-text-state]')?.hidden).toBe(true);
    expect(view.recognizeButton.hidden).toBe(false);
    expect(view.sliderButton.hidden).toBe(true);
    view.showContext('slider');
    expect(view.recognizeButton.hidden).toBe(true);
    expect(view.sliderButton.hidden).toBe(false);
    view.showContext('none');
    expect(root.querySelector<HTMLElement>('[data-text-state]')?.hidden).toBe(false);
    expect(view.recognizeButton.hidden).toBe(false);
    expect(root.querySelector('[data-context-title]')?.textContent).toBe('还没找到验证码');
    expect(root.querySelector('[role="tablist"]')).toBeNull();
    const details = root.querySelector<HTMLDetailsElement>('[data-binding-help]')!;
    expect(details.open).toBe(false);
    details.querySelector<HTMLElement>('summary')!.click();
    expect(details.open).toBe(true);
  });

  it('distinguishes a pending site lookup from an unsupported page', () => {
    const root = document.createElement('main');
    const view = createPopupView(root, 'en');
    const state = { hostname: 'Reading site...', accessMode: 'selected', checked: false, disabled: true, accessGranted: false, recognitionAvailable: false } as const;
    view.render({ ...state, status: 'Reading site settings...' });
    expect(root.querySelector<HTMLElement>('[data-text-state]')?.hidden).toBe(true);
    expect(root.querySelector('[data-popup-status]')?.classList.contains('visually-hidden')).toBe(false);
    view.render({ ...state, hostname: 'Unsupported page', status: 'This page is not supported.' });
    expect(root.querySelector<HTMLElement>('[data-text-state]')?.hidden).toBe(false);
    expect(root.querySelector('[data-context-title]')?.textContent).toBe('Open a website to begin');
    expect(view.recognizeButton.disabled).toBe(true);
  });

  it('adapts the permission action to all-site and selected-site modes', () => {
    const root = document.createElement('main');
    document.body.append(root);
    const view = createPopupView(root);
    view.render({ hostname: 'portal.example.test', accessMode: 'all', checked: false, disabled: true, accessGranted: false, recognitionAvailable: true, status: '启用全站访问后开始自动识别。' });
    expect(view.accessButton.textContent).toBe('授权所有网站');
    expect(view.accessButton.closest('details')).toBeNull();
    expect(view.checkbox.closest<HTMLElement>('[data-controls-panel]')?.hidden).toBe(true);
    view.render({ hostname: 'portal.example.test', accessMode: 'selected', checked: false, disabled: true, accessGranted: false, recognitionAvailable: true, status: '允许访问此网站后开始自动识别。' });
    expect(view.accessButton.textContent).toBe('允许此网站');
    view.render({ hostname: 'portal.example.test', accessMode: 'selected', checked: false, disabled: true, accessGranted: false, recognitionAvailable: true, status: '允许访问此网站后开始自动识别。', error: '需要授权后才能自动识别。' });
    expect(root.querySelector<HTMLElement>('[data-access-copy]')?.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('[data-access-panel]')?.hidden).toBe(false);
    expect(root.querySelector('[role="alert"]')?.textContent).toBe('需要授权后才能自动识别。');
    view.render({ hostname: 'portal.example.test', accessMode: 'selected', checked: true, disabled: false, accessGranted: true, recognitionAvailable: true, status: '此网站已开启自动识别。' });
    expect(root.querySelector<HTMLElement>('[data-access-panel]')?.hidden).toBe(true);
    expect(view.checkbox.checked).toBe(true);
    root.remove();
  });

  it.each([
    ['zh_CN', '问题反馈', '前往 GitHub 反馈问题'],
    ['en', 'Feedback', 'Report an issue on GitHub'],
  ] as const)('opens a blank GitHub issue without passing page or environment data (%s)', (locale, label, destination) => {
    const root = document.createElement('main');
    const view = createPopupView(root, locale);
    view.render({ hostname: 'private.example.test', accessMode: 'selected', checked: false, disabled: false, accessGranted: false, recognitionAvailable: true, status: 'Ready' });
    const link = root.querySelector<HTMLAnchorElement>('[data-report-issue]');
    expect(link?.href).toBe('https://github.com/hongshuo-wang/local-captcha-solver/issues/new');
    expect(link?.textContent).toBe(label);
    expect(link?.getAttribute('aria-label')).toContain(destination);
    expect(link?.closest('details')).toBeNull();
    expect(link?.relList.contains('noreferrer')).toBe(true);
  });

  it('keeps current-page feedback separate from practice, other sites and earlier documents on the same site', () => {
    const root = document.createElement('main');
    const view = createPopupView(root);
    view.render({ hostname: 'portal.example.test', accessMode: 'selected', checked: true, disabled: false, accessGranted: true, recognitionAvailable: true, status: '', error: '无法在当前页面启动识别。' });
    const logs: ModelStatusSnapshot['logs'] = [
      { at: 1000, kind: 'recognition', outcome: 'success', message: '本地识别完成' },
      { at: 1100, kind: 'workflow', outcome: 'success', site: 'other.example.test', message: '其他网站已填入' },
      { at: 1200, kind: 'workflow', outcome: 'success', site: 'portal.example.test', message: '上一页已填入' },
    ];
    for (const log of logs) {
      view.renderModelStatus({ status: 'ready', progress: 100, message: 'ready', logs: [log] });
      expect(root.textContent).not.toContain(log.message);
      expect(root.querySelector('[data-model-summary]')?.textContent).toBe('本地就绪');
      expect(root.querySelector('[data-workspace-error]')?.textContent).toBe('无法在当前页面启动识别。');
    }
  });

  it('renders localized English model status and retry controls', () => {
    const root = document.createElement('main');
    document.body.append(root);
    const view = createPopupView(root, 'en');
    view.renderModelStatus({ status: 'error', progress: 0, message: '本地识别模型不可用', logs: [{ at: 1000, kind: 'recognition', outcome: 'failure', message: '识别失败' }] });
    expect(root.querySelector('[data-open-updates]')?.getAttribute('aria-label')).toBe('What’s new');
    expect(root.querySelector('[data-model-summary]')?.textContent).toBe('Unavailable');
    expect(root.textContent).not.toContain('Recognition failed');
    expect(view.modelRetry.hidden).toBe(false);
    view.renderModelStatus({ status: 'loading', progress: 50, message: 'loading', logs: [] });
    expect(root.querySelector('[data-model-summary]')?.textContent).toBe('Preparing locally');
    expect(view.modelRetry.hidden).toBe(true);
    view.renderModelStatus({ status: 'ready', progress: 100, message: 'ready', logs: [{ at: 1100, kind: 'warmup', outcome: 'success', message: 'ready' }] });
    expect(root.querySelector('[data-model-summary]')?.textContent).toBe('Ready locally');
    root.remove();
  });

  it('exports diagnostics without changing stored values', () => {
    const snapshot: ModelStatusSnapshot = { status: 'ready', progress: 100, message: 'ready', logs: [{ at: 1000, kind: 'workflow', outcome: 'success', message: 'done', site: 'portal.example.test' }] };
    expect(JSON.parse(formatDiagnosticSnapshot(snapshot))).toEqual(snapshot);
  });

  it('wires model retry, site state, and the options-page command', async () => {
    const root = document.createElement('main');
    document.body.append(root);
    const sendMessage = vi.fn(async (message: { type: string }) => {
      if (message.type === 'captcha:get-model-status' || message.type === 'captcha:retry-model-warmup') return { status: 'error', progress: 0, message: 'model unavailable', logs: [] } satisfies ModelStatusSnapshot;
      if (message.type === 'captcha:get-site-state') return { enabled: false };
      return { enabled: true };
    });
    const adapter: PopupControllerAdapter = {
      tabs: {
        query: vi.fn(async () => [{ id: 7, url: 'https://portal.example.test/login' }]),
        sendMessage: vi.fn(async () => ({ state: 'no_candidate' })),
      },
      runtime: { sendMessage },
      permissions: { contains: vi.fn(async () => true), request: vi.fn(async () => true) },
    };
    const openSettings = vi.fn(async () => undefined);
    const closePopup = vi.fn();
    const openUpdates = vi.fn(async () => undefined);
    startPopup(root, adapter, 'zh_CN', openSettings, closePopup, undefined, true, openUpdates);
    root.querySelector<HTMLButtonElement>('[data-open-updates]')!.click();
    expect(openUpdates).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith({ type: 'captcha:get-model-status' }));
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith({ type: 'captcha:get-site-state' }));
    (root.querySelector('[data-model-retry]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith({ type: 'captcha:retry-model-warmup' }));
    (root.querySelector('[data-open-settings]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(openSettings).toHaveBeenCalledOnce());
    (root.querySelector('[data-recognize-page]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(adapter.tabs.sendMessage).toHaveBeenCalledWith(7, { type: 'captcha:recognize-page' }));
    await vi.waitFor(() => expect(closePopup).toHaveBeenCalledOnce());
    root.remove();
  });

  it.each(['not-found', 'unsupported', 'low-confidence'] as const)('offers manual targets for the %s slider result', async (state) => {
    const root = document.createElement('main');
    const adapter: PopupControllerAdapter = {
      tabs: { query: vi.fn(async () => [{ id: 7, url: 'https://portal.example.test/login' }]) },
      runtime: { sendMessage: vi.fn(async (message: { type: string }) => {
        if (message.type === 'captcha:get-model-status') return { status: 'ready', progress: 100, message: 'ready', logs: [] } satisfies ModelStatusSnapshot;
        if (message.type === 'captcha:get-slider-state') return { supported: true, enabled: true, debuggerGranted: true, hostname: 'portal.example.test', activity: { state, trigger: 'automatic', at: 1000 } };
        return { enabled: true };
      }) },
      permissions: { contains: vi.fn(async () => true), request: vi.fn(async () => true) },
    };
    startPopup(root, adapter, 'en');
    await vi.waitFor(() => expect(root.querySelector<HTMLElement>('[data-slider-panel]')?.dataset.state).toBe(state === 'unsupported' ? 'not-found' : state));
    expect(root.querySelector<HTMLDetailsElement>('[data-binding-help]')?.open).toBe(state !== 'low-confidence');
    if (state !== 'low-confidence') expect(root.querySelector('[data-slider-status]')?.textContent).toContain('manual binding controls');
  });

  it('shows only static recognition when the browser has no slider capability', async () => {
    const root = document.createElement('main');
    document.body.append(root);
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:get-model-status'
      ? { status: 'ready', progress: 100, message: 'ready', logs: [] } satisfies ModelStatusSnapshot
      : { enabled: true });
    const adapter: PopupControllerAdapter = {
      tabs: { query: vi.fn(async () => [{ id: 7, url: 'https://portal.example.test/login' }]), sendMessage: vi.fn(async () => ({ state: 'no_candidate' })) },
      runtime: { sendMessage },
      permissions: { contains: vi.fn(async () => true), request: vi.fn(async () => true) },
    };

    startPopup(root, adapter, 'zh_CN', undefined, undefined, undefined, false);

    expect(root.querySelector('[data-bind="slider"]')).toBeNull();
    expect(root.querySelector<HTMLElement>('[data-slider-enabled]')?.hidden).toBe(true);
    expect(root.querySelector('label[for="slider-enabled"]')).toBeNull();
    expect(root.querySelector<HTMLElement>('[data-run-slider]')?.hidden).toBe(true);
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith({ type: 'captcha:get-model-status' }));
    expect(sendMessage).not.toHaveBeenCalledWith({ type: 'captcha:get-slider-state' });
    root.remove();
  });

  it('loads and persists the current site CAPTCHA type', async () => {
    const root = document.createElement('main');
    document.body.append(root);
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:get-model-status'
      ? { status: 'ready', progress: 100, message: 'ready', logs: [] } satisfies ModelStatusSnapshot
      : { enabled: true });
    const adapter: PopupControllerAdapter = {
      tabs: { query: vi.fn(async () => [{ id: 7, url: 'https://portal.example.test/login' }]), sendMessage: vi.fn(async () => ({ state: 'no_candidate' })) },
      runtime: { sendMessage },
      permissions: { contains: vi.fn(async () => true), request: vi.fn(async () => true) },
    };
    const read = vi.fn(async () => 'letters' as const);
    const write = vi.fn(async (_mode: 'auto' | 'digits' | 'letters' | 'alphanumeric' | 'arithmetic') => undefined);
    startPopup(root, adapter, 'zh_CN', undefined, undefined, { read, write });
    await vi.waitFor(() => expect(root.querySelector<HTMLSelectElement>('[data-captcha-mode]')?.value).toBe('letters'));
    const select = root.querySelector<HTMLSelectElement>('[data-captcha-mode]')!;
    select.value = 'alphanumeric';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(write).toHaveBeenCalledWith('alphanumeric'));
    root.remove();
  });

  it('prepares the slider content script before manual handling and site enablement', async () => {
    const root = document.createElement('main');
    document.body.append(root);
    const runtimeMessages: string[] = [];
    let injected = false;
    const sendMessage = vi.fn(async (message: { type: string }) => {
      runtimeMessages.push(message.type);
      if (message.type === 'captcha:get-model-status') return { status: 'ready', progress: 100, message: 'ready', logs: [] } satisfies ModelStatusSnapshot;
      if (message.type === 'captcha:get-site-state') return { enabled: true };
      if (message.type === 'captcha:get-slider-state') return { supported: true, enabled: false, debuggerGranted: true, hostname: 'portal.example.test' };
      if (message.type === 'captcha:set-slider-enabled') return { supported: true, enabled: true, debuggerGranted: true, hostname: 'portal.example.test' };
      if (message.type === 'captcha:run-slider') return { state: 'success' };
      return { reconciled: true };
    });
    const tabSendMessage = vi.fn(async (_tabId: number, message: { type: string }) => {
      if (message.type === 'captcha:ping') return injected ? { ok: true } : undefined;
      return undefined;
    });
    const executeScript = vi.fn(async () => { injected = true; });
    const adapter: PopupControllerAdapter = {
      tabs: {
        query: vi.fn(async () => [{ id: 7, url: 'https://portal.example.test/login' }]),
        sendMessage: tabSendMessage,
      },
      scripting: { executeScript },
      runtime: { sendMessage },
      permissions: { contains: vi.fn(async () => true), request: vi.fn(async () => true) },
    };
    startPopup(root, adapter, 'zh_CN');
    await vi.waitFor(() => expect((root.querySelector('[data-slider-enabled]') as HTMLInputElement | null)?.disabled).toBe(false));
    expect(root.querySelector('[data-slider-state-title]')?.textContent).toBe('发现拼图滑块');

    (root.querySelector('[data-slider-enabled]') as HTMLInputElement).click();
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith({ type: 'captcha:set-slider-enabled', enabled: true, hostname: 'portal.example.test' }));
    await vi.waitFor(() => expect(executeScript).toHaveBeenCalledWith({ target: { tabId: 7, allFrames: true }, files: ['content-scripts/content.js'] }));
    expect(root.querySelector('[data-slider-state-title]')?.textContent).toBe('滑块自动处理已开启');

    (root.querySelector('[data-run-slider]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith({ type: 'captcha:run-slider' }));
    await vi.waitFor(() => expect(root.querySelector('[data-slider-status]')?.textContent).toBe('滑块验证已通过。'));
    expect(runtimeMessages).toContain('captcha:reconcile-access');
    root.remove();
  });

  it('shows automatic takeover progress and completion without a manual click', async () => {
    const root = document.createElement('main');
    document.body.append(root);
    let sliderReadCount = 0;
    const sendMessage = vi.fn(async (message: { type: string }) => {
      if (message.type === 'captcha:get-model-status') return { status: 'ready', progress: 100, message: 'ready', logs: [] } satisfies ModelStatusSnapshot;
      if (message.type === 'captcha:get-site-state') return { enabled: true };
      if (message.type === 'captcha:get-slider-state') {
        sliderReadCount += 1;
        return {
          supported: true,
          enabled: true,
          debuggerGranted: true,
          hostname: 'portal.example.test',
          activity: sliderReadCount === 1
            ? { state: 'running', trigger: 'automatic', at: 1000 }
            : { state: 'success', trigger: 'automatic', at: 1100 },
        };
      }
      return { enabled: true };
    });
    const adapter: PopupControllerAdapter = {
      tabs: { query: vi.fn(async () => [{ id: 7, url: 'https://portal.example.test/login' }]), sendMessage: vi.fn(async () => ({ ok: true })) },
      runtime: { sendMessage },
      permissions: { contains: vi.fn(async () => true), request: vi.fn(async () => true) },
    };
    startPopup(root, adapter, 'zh_CN');

    await vi.waitFor(() => expect(root.querySelector('[data-slider-state-title]')?.textContent).toBe('正在自动拖动'));
    expect(root.querySelector('[data-slider-panel]')?.getAttribute('data-state')).toBe('running');
    expect(root.querySelector<HTMLElement>('[data-run-slider]')?.hidden).toBe(false);
    expect(root.querySelector('[data-slider-state-mode]')?.textContent).toBe('自动处理');
    await vi.waitFor(() => expect(root.querySelector('[data-slider-state-title]')?.textContent).toBe('已自动完成拖动'), { timeout: 1200 });
    expect(root.querySelector('[data-slider-panel]')?.getAttribute('data-state')).toBe('success');
    root.remove();
  });

  it('opens the slider workspace when the current page contains a slider challenge', async () => {
    const root = document.createElement('main');
    document.body.append(root);
    const sendMessage = vi.fn(async (message: { type: string }) => {
      if (message.type === 'captcha:get-model-status') return { status: 'ready', progress: 100, message: 'ready', logs: [] } satisfies ModelStatusSnapshot;
      if (message.type === 'captcha:get-site-state') return { enabled: true };
      if (message.type === 'captcha:get-slider-state') return { supported: true, enabled: true, debuggerGranted: true, hostname: 'portal.example.test' };
      return { enabled: true };
    });
    const tabSendMessage = vi.fn(async (_tabId: number, message: { type: string }) => message.type === 'captcha:page-context' ? { kind: 'slider' } : undefined);
    const adapter: PopupControllerAdapter = {
      tabs: { query: vi.fn(async () => [{ id: 7, url: 'https://portal.example.test/login' }]), sendMessage: tabSendMessage },
      runtime: { sendMessage },
      permissions: { contains: vi.fn(async () => true), request: vi.fn(async () => true) },
    };

    startPopup(root, adapter, 'zh_CN');

    await vi.waitFor(() => expect(root.querySelector<HTMLElement>('[data-run-slider]')?.hidden).toBe(false));
    expect(tabSendMessage).toHaveBeenCalledWith(7, { type: 'captcha:page-context' });
    root.remove();
  });
  it('keeps the popup open with binding guidance when no CAPTCHA is in view', async () => {
    const root = document.createElement('main');
    document.body.append(root);
    const close = vi.fn();
    const adapter: PopupControllerAdapter = {
      tabs: { query: async () => [{ id: 7, url: 'https://portal.example.test/login' }], sendMessage: async (_tab, message) => (message as { type: string }).type === 'captcha:page-context' ? { kind: 'none' } : { state: 'no_candidate' } },
      runtime: { sendMessage: async () => ({ enabled: false }) },
      permissions: { contains: async () => true, request: async () => true },
    };
    startPopup(root, adapter, 'en', undefined, close, undefined, false);
    await vi.waitFor(() => expect(root.querySelector('[data-context-title]')?.textContent).toBe('No CAPTCHA in view yet'));
    root.querySelector<HTMLButtonElement>('[data-recognize-page]')!.click();
    await vi.waitFor(() => expect(root.querySelector<HTMLDetailsElement>('[data-binding-help]')?.open).toBe(true));
    expect(close).not.toHaveBeenCalled();
    root.remove();
  });

});
