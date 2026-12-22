import { describe, expect, it, vi } from 'vitest';

import { startOptions, type OptionsBrowser } from '../../entrypoints/options/main';
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from '../../src/platform/settings-store';
import { createModelStatusStore, type ModelStatusSnapshot } from '../../src/background/model-status';

async function navigateBeforeMount(view: 'static' | 'slider' | 'diagnostics' | 'about') {
  if (location.hash === `#${view}`) return;
  await new Promise<void>(resolve => {
    function arrived(event: HashChangeEvent) {
      if (new URL(event.newURL).hash !== `#${view}`) return;
      window.removeEventListener('hashchange', arrived);
      resolve();
    }
    window.addEventListener('hashchange', arrived);
    location.hash = view;
  });
}

function harness() {
  const values = new Map<string, unknown>();
  const request = vi.fn(async () => true);
  const remove = vi.fn(async () => true);
  const contains = vi.fn(async (_details: { origins: string[] }) => false);
  let retrying = false;
  const savedBindings: unknown[] = [];
  const removeBinding = vi.fn(async (scope?: string, kind?: string) => {
    const index = savedBindings.findIndex(item => typeof item === 'object' && item !== null && 'scope' in item && item.scope === scope && 'kind' in item && item.kind === kind);
    if (index >= 0) savedBindings.splice(index, 1);
    return { ok: index >= 0 };
  });
  const sendMessage = vi.fn(async (message: { type?: string; scope?: string; kind?: string }): Promise<unknown> => {
    if (message.type === 'captcha:list-bindings') return { ok: true, bindings: [...savedBindings] };
    if (message.type === 'captcha:remove-binding') return removeBinding(message.scope, message.kind);
    if (message.type === 'captcha:retry-model-warmup') {
      retrying = true;
      return { status: 'loading', progress: 50, message: 'loading', logs: [] };
    }
    if (message.type === 'captcha:get-model-status') {
      if (retrying) retrying = false;
      return { status: 'ready', progress: 100, message: 'ready', logs: [] };
    }
    if (message.type === 'captcha:clear-diagnostics') {
      return { cleared: true, snapshot: { status: 'ready', progress: 100, message: 'ready', logs: [] } };
    }
    return { reconciled: true };
  });
  const extension: OptionsBrowser = {
    storage: { local: {
      async get(key) { return { [key]: values.get(key) }; },
      async set(next) { for (const [key, value] of Object.entries(next)) values.set(key, value); },
    } },
    permissions: { request, remove, contains },
    runtime: { sendMessage, getManifest: () => ({ version: '1.0.0', permissions: ['debugger'] }), getURL: (path) => `chrome-extension://test/${path}` },
    i18n: { getUILanguage: () => 'zh-CN' },
  };
  return { extension, values, request, remove, contains, sendMessage, savedBindings, removeBinding };
}

describe('options entrypoint', () => {
  it('switches languages directly, retries a failed save, and preserves the current view and preferences', async () => {
    const app = harness();
    const saved = { ...DEFAULT_SETTINGS, autoFill: false, copyOnNoField: true, onboardingComplete: true, lastSeenUpgradeGuide: '1.3.3' };
    app.values.set(SETTINGS_STORAGE_KEY, saved);
    const save = vi.spyOn(app.extension.storage.local, 'set').mockRejectedValueOnce(new Error('Storage unavailable'));
    await new Promise<void>((resolve) => {
      window.addEventListener('hashchange', () => resolve(), { once: true });
      location.hash = 'about';
    });
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    expect(root.querySelectorAll('[data-language]')).toHaveLength(2);
    expect(root.querySelector('[data-language="zh_CN"]')?.getAttribute('aria-pressed')).toBe('true');
    const english = root.querySelector<HTMLButtonElement>('[data-language="en"]')!;
    english.focus();
    english.click();
    await vi.waitFor(() => expect(root.querySelector<HTMLElement>('.language-error')?.hidden).toBe(false));
    expect(app.values.get(SETTINGS_STORAGE_KEY)).toEqual(saved);
    expect(root.querySelector('[data-language="zh_CN"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(english.hasAttribute('aria-disabled')).toBe(false);

    english.click();
    await vi.waitFor(() => expect(root.querySelector('[data-language="en"]')?.getAttribute('aria-pressed')).toBe('true'));
    expect(app.values.get(SETTINGS_STORAGE_KEY)).toEqual({ ...saved, interfaceLocale: 'en' });
    expect(root.querySelector<HTMLElement>('[data-view="about"]')?.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('.language-error')?.hidden).toBe(true);
    expect(document.activeElement).toBe(root.querySelector('[data-language="en"]'));
    expect(location.hash).toBe('#about');
    expect(app.request).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(2);
    root.remove();
    location.hash = '';
  });

  it('persists the direct-fill preference from the filling section', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS, directFill: true });
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    const toggle = root.querySelector<HTMLInputElement>('#settings-direct-fill')!;
    expect(toggle.checked).toBe(true);
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      expect((app.values.get(SETTINGS_STORAGE_KEY) as { directFill?: boolean }).directFill).toBe(false);
    });
    root.remove();
  });

  it('keeps settings focused on static recognition when sliders are unavailable', async () => {
    const app = harness();
    app.extension.runtime.getManifest = () => ({ version: '1.0.0', permissions: [] });
    location.hash = 'slider';
    const root = document.createElement('div');
    document.body.append(root);

    await startOptions(root, app.extension);

    expect(root.querySelector('[data-nav="slider"]')).toBeNull();
    expect((root.querySelector('[data-view="static"]') as HTMLElement).hidden).toBe(false);
    expect((root.querySelector('[data-view="slider"]') as HTMLElement).textContent).toBe('');
    root.remove();
    location.hash = '';
  });

  it('renders the privacy-first selected-site default and can switch access modes', async () => {
    const app = harness();
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    expect(root.textContent).toContain('静态验证码');
    expect(root.querySelector('#static-access-title')?.textContent).toBe('网站访问');
    expect(root.querySelector('[data-mode="selected"]')?.getAttribute('aria-pressed')).toBe('true');
    (root.querySelector('[data-mode="all"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(app.request).toHaveBeenCalledWith({ origins: ['http://*/*', 'https://*/*'] }));
    await vi.waitFor(() => expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({ accessMode: 'all' }));
    await vi.waitFor(() => expect(root.querySelector('[data-mode="selected"]')).not.toBeNull());
    (root.querySelector('[data-mode="selected"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(app.remove).toHaveBeenCalledWith({ origins: ['http://*/*', 'https://*/*'] }));
    expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({ accessMode: 'selected' });
    root.remove();
  });

  it.each(['static', 'slider'] as const)('recovers missing all-sites access from %s settings after a denied request', async (view) => {
    const app = harness();
    const saved = { ...DEFAULT_SETTINGS, accessMode: 'all', sliderAccessMode: 'all' };
    app.values.set(SETTINGS_STORAGE_KEY, saved);
    app.request.mockResolvedValueOnce(false);
    await new Promise<void>((resolve) => {
      window.addEventListener('hashchange', () => resolve(), { once: true });
      location.hash = view;
    });
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    const panel = () => root.querySelector(`[data-view="${view}"]`)!;
    const grant = () => panel().querySelector<HTMLButtonElement>(`[data-grant-${view}]`)!;
    expect(panel().querySelector('.access-state')?.getAttribute('data-granted')).toBe('false');
    expect(app.request).not.toHaveBeenCalled();
    grant().click();
    await vi.waitFor(() => expect(panel().querySelector('.inline-status.error')?.textContent).toBe('未获得所有网站的访问权限，请重试。'));
    expect(app.values.get(SETTINGS_STORAGE_KEY)).toEqual(saved);
    app.contains.mockResolvedValue(true);
    grant().click();
    await vi.waitFor(() => expect(panel().querySelector('.access-state')?.getAttribute('data-granted')).toBe('true'));
    expect(app.request).toHaveBeenCalledTimes(2);
    expect(app.request).toHaveBeenLastCalledWith({ origins: ['http://*/*', 'https://*/*'] });
    expect(grant()).toBeNull();
    root.remove();
    location.hash = '';
  });

  it('adds an exact authorized hostname through a direct permission gesture', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS, accessMode: 'selected', onboardingComplete: true });
    location.hash = 'settings';
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    const addSite = root.querySelector<HTMLDetailsElement>('#static-add-site')!;
    expect(addSite.open).toBe(false);
    addSite.querySelector('summary')!.click();
    expect(addSite.open).toBe(true);
    const form = root.querySelector('[data-site-form]') as HTMLFormElement;
    (form.elements.namedItem('hostname') as HTMLInputElement).value = 'Login.Example.test/path';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(app.request).toHaveBeenCalledWith({ origins: ['http://login.example.test/*', 'https://login.example.test/*'] }));
    await vi.waitFor(() => expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({ selectedSites: [{ hostname: 'login.example.test', includeSubdomains: false }] }));
    root.remove();
  });

  it.each([
    ['ready', 100, 'Model ready'],
    ['loading', 50, 'Loading local model'],
    ['error', 0, 'Local model unavailable'],
  ] as const)('localizes the %s model status independently of background messages', async (status, progress, expected) => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS, interfaceLocale: 'en' });
    app.sendMessage.mockResolvedValue({ status, progress, message: '后台消息', logs: [] });
    location.hash = 'diagnostics';
    const root = document.createElement('div');
    await startOptions(root, app.extension);
    expect(root.querySelector('#diagnostic-model')?.textContent).toBe(expected);
    location.hash = '';
  });

  it('polls a model retry through to its final status', async () => {
    const app = harness();
    location.hash = 'diagnostics';
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);

    (root.querySelector('[data-retry-model]') as HTMLButtonElement).click();
    expect((root.querySelector('[data-retry-model]') as HTMLButtonElement).disabled).toBe(true);
    expect(root.textContent).toContain('正在重新加载');
    await vi.waitFor(() => expect(root.querySelector('.model-state')?.getAttribute('data-state')).toBe('ready'), { timeout: 1_500 });
    expect(root.querySelector('#diagnostic-model')?.textContent).toBe('模型已就绪');
    expect(app.sendMessage).toHaveBeenCalledWith({ type: 'captcha:retry-model-warmup' });
    expect(app.sendMessage).toHaveBeenCalledWith({ type: 'captcha:get-model-status' });

    root.remove();
    location.hash = '';
  });

  it('clears diagnostics from the full-tab options page', async () => {
    const app = harness();
    location.hash = 'diagnostics';
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);

    (root.querySelector('[data-clear-diagnostics]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(app.sendMessage).toHaveBeenCalledWith({ type: 'captcha:clear-diagnostics' }));
    await vi.waitFor(() => expect(root.textContent).toContain('暂无诊断记录'));
    expect(root.querySelector('.diagnostics-empty a')?.textContent).toBe('设置网站访问');
    expect(root.querySelector('.diagnostics-empty a')?.getAttribute('href')).toBe('#static');

    root.remove();
    location.hash = '';
  });

  it('shows candidate scoring context for workflow diagnostics', async () => {
    const app = harness();
    app.sendMessage.mockImplementation(async () => ({
      status: 'ready', progress: 100, message: 'ready',
      logs: [{
        at: 1000, kind: 'workflow', outcome: 'skipped', message: '自动扫描未执行', site: 'chatgpt.com',
        frameSite: 'challenges.cloudflare.com', trigger: 'automatic', source: 'shield.png',
        sourceHost: 'challenges.cloudflare.com', width: 120, height: 40, score: 75,
        attrMatch: 'challenge', attrText: 'challenge-icon', nearbyMatch: '请完成验证', reason: 'below_threshold',
      }],
    }));
    location.hash = 'diagnostics';
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);

    const text = root.querySelector('.diagnostic-stream')!.textContent!;
    expect(text).toContain('chatgpt.com');
    expect(text).toContain('frame=challenges.cloudflare.com');
    expect(text).toContain('shield.png');
    expect(text).toContain('score=75');
    expect(text).toContain('attr=challenge');
    expect(text).toContain('nearby=请完成验证');
    expect(text).toContain('120×40');
    expect(text).toContain('reason=below_threshold');

    root.remove();
    location.hash = '';
  });

  it('distinguishes recognition from filling, including persisted workflow actions and unknown successes', async () => {
    const app = harness();
    const store = createModelStatusStore();
    store.recognitionStarted();
    store.recognitionSucceeded(10, .98);
    for (const outcome of ['filled', 'confirmation', 'copied', 'no_field', 'failed', 'skipped'] as const) store.workflowCompleted(outcome);
    const logs = [...store.snapshot().logs, { at: 123, kind: 'workflow', outcome: 'success', message: 'legacy' }];
    app.sendMessage.mockImplementation(async () => ({ ...store.snapshot(), logs }));
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS, interfaceLocale: 'en' });
    location.hash = 'diagnostics';
    const root = document.createElement('div');
    await startOptions(root, app.extension);
    expect([...root.querySelectorAll('.diagnostic-badge')].map(node => node.textContent).reverse()).toEqual([
      'Started', 'Recognized', 'Filled', 'Awaiting confirmation', 'Copied', 'No field found', 'Did not complete', 'Skipped', 'Completed',
    ]);
    expect(root.querySelector('.diagnostic-site')?.textContent).toBe('legacy');
    expect(root.querySelector('.diagnostic-badge[data-tone="error"]')?.textContent).toBe('Did not complete');
    expect(root.querySelector('#diagnostic-scope')?.textContent).toContain('never sent automatically');
    expect(root.querySelector('.diagnostic-stream')?.textContent).toContain('CAPTCHA filled');
    location.hash = '';
  });

  it('copies just the chosen record, including after a live refresh and a clipboard failure', async () => {
    const app = harness();
    const logs = ['a', 'b'].map((site, at) => ({ site: `${site}.example.test`, at, kind: 'recognition', outcome: 'success', message: site, recognizedText: `sample-${site}` }));
    app.sendMessage.mockImplementation(async () => ({ status: 'ready', progress: 100, message: 'ready', logs: [...logs] }));
    await navigateBeforeMount('diagnostics');
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const root = document.createElement('div');
    document.body.append(root);
    try {
      await startOptions(root, app.extension);
      expect(root.querySelector('#diagnostic-count')?.textContent).toBe('2 条记录');
      expect(root.querySelector('#diagnostic-scope')?.textContent).toContain('绑定摘要、扩展版本和浏览器信息');
      const row = root.querySelectorAll('.diagnostic-row')[1]!;
      const details = row.querySelector('details')!;
      const summary = details.querySelector('summary')!;
      expect(details.open).toBe(false);
      expect(summary.querySelector('time')?.textContent).toMatch(/^\d\d:\d\d:\d\d$/);
      expect(summary.querySelector('.diagnostic-site')?.textContent).toBe('a.example.test');
      expect(summary.textContent).not.toContain('result=success');
      summary.click();
      expect(details.open).toBe(true);
      expect(details.querySelector('.diagnostic-raw')?.textContent).toContain('result=success');
      row.querySelector<HTMLButtonElement>('[data-copy-record]')!.click();
      expect(details.open).toBe(true);
      expect(JSON.parse(writeText.mock.calls[0]![0])).toEqual(logs[0]);
      summary.focus();
      logs.push({ ...logs[0]!, message: 'new' }); // A second event with the same timestamp.
      await vi.waitFor(() => expect(root.querySelector('#diagnostic-count')?.textContent).toBe('3 条记录'), { timeout: 1500 });
      expect(root.querySelectorAll('.diagnostic-row details[open]')).toHaveLength(1);
      const restored = root.querySelector<HTMLElement>('.diagnostic-row:last-child details[open] > summary')!;
      expect(restored).toBe(document.activeElement);
      restored.click();
      expect(root.querySelector('.diagnostic-row details[open]')).toBeNull();
      const newest = root.querySelector<HTMLButtonElement>('[data-copy-record]')!;
      writeText.mockRejectedValueOnce(new Error('blocked'));
      newest.click();
      await vi.waitFor(() => expect(newest.textContent).toBe('复制失败'));
      newest.click();
      await vi.waitFor(() => expect(newest.textContent).toBe('已复制'));
      expect(JSON.parse(writeText.mock.calls.at(-1)![0])).toEqual(logs[2]);
    } finally { writeText.mockRestore(); root.remove(); location.hash = ''; }
  });

  it('summarizes recorded confidence per site so the threshold can be chosen from data', async () => {
    const app = harness();
    app.sendMessage.mockImplementation(async () => ({
      status: 'ready', progress: 100, message: 'ready',
      logs: [
        { at: 1000, kind: 'workflow', outcome: 'success', message: '识别完成，等待确认', site: 'portal.example.test', reason: 'low_confidence', confidence: .52 },
        { at: 2000, kind: 'workflow', outcome: 'success', message: '已填入验证码', site: 'portal.example.test', confidence: .94 },
        { at: 3000, kind: 'workflow', outcome: 'success', message: '已填入验证码', site: 'shop.example.test', confidence: .99 },
        { at: 3500, kind: 'workflow', outcome: 'success', message: '识别完成，等待确认', site: 'mixed.example.test', reason: 'ambiguous_reading', confidence: .98, confidenceThreshold: .9 },
      ],
    }));
    location.hash = 'diagnostics';
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);

    const disclosure = root.querySelector<HTMLDetailsElement>('.diagnostic-digest')!;
    expect(disclosure.open).toBe(false);
    disclosure.querySelector('summary')!.click();
    expect(disclosure.open).toBe(true);
    expect(root.querySelector('.diagnostic-row details[open]')).toBeNull();
    const digest = disclosure.textContent!;
    expect(digest).toContain('portal.example.test');
    expect(digest).toContain('最低 52%');
    expect(digest).toContain('最高 94%');
    expect(digest).toContain('最近一次 94%');
    expect(digest).toContain('低于当前门槛 2/2 次');
    expect(digest).toContain('shop.example.test');
    expect(digest).toContain('最低只能设为 80%');

    const stream = root.querySelector('.diagnostic-stream')!.textContent!;
    expect(stream).toContain('识别完成，等待确认');
    expect(stream).toContain('置信度 52%，低于门槛');
    expect(stream).toContain('已填入验证码');
    expect(stream).toContain('置信度 94%');
    expect(stream).toContain('置信度 98%，另一种读法接近');
    expect(stream).toContain('threshold=90%');
    expect(stream).not.toContain('置信度 98% · 低于门槛');
    expect(stream).not.toContain('置信度 99% · 低于门槛');

    root.remove();
    location.hash = '';
  });

  it('refreshes stored diagnostics without replacing controls and displays persistence failures', async () => {
    const app = harness();
    let storageChanged: (changes: Record<string, unknown>, area: string) => void = () => undefined;
    app.extension.storage.onChanged = { addListener: (callback) => { storageChanged = callback; } };
    let latest: ModelStatusSnapshot = { status: 'ready', progress: 100, message: 'ready', diagnosticStorage: 'ready', logs: [] };
    app.sendMessage.mockImplementation(async () => latest);
    location.hash = 'diagnostics';
    const root = document.createElement('div');
    document.body.append(root);
    try {
      await startOptions(root, app.extension);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      const copy = root.querySelector('[data-copy-diagnostics]');
      latest = { ...latest, diagnosticStorage: 'error', logs: [{ at: 1000, kind: 'workflow', outcome: 'failure', message: 'failed', reason: 'image_unavailable', error: 'capture_failed', match: 'none', confidence: .45 }] };
      storageChanged({ 'captcha-diagnostic-logs': {} }, 'local');
      await vi.waitFor(() => expect(root.querySelector('.diagnostic-stream')?.textContent).toContain('reason=image_unavailable'));
      expect(root.querySelector('.diagnostic-stream')?.textContent).toContain('error=capture_failed');
      expect(root.querySelector('.diagnostic-stream')?.textContent).toContain('confidence=45%');
      expect(root.querySelector('.diagnostic-stream')?.textContent).toContain('match=none');
      expect(root.querySelector('[data-diagnostic-storage]')?.textContent).toContain('未能保存到本地');
      expect(root.querySelector('[data-copy-diagnostics]')).toBe(copy);
    } finally { root.remove(); location.hash = ''; }
  });

  it('shows binding failures and copies the latest records with issue formatting and environment details', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS, interfaceLocale: 'en' });
    let latest: ModelStatusSnapshot = {
      status: 'ready', progress: 100, message: 'ready',
      logs: [{ at: 1000, kind: 'binding', outcome: 'failure', message: '未能选中绑定目标', site: 'example.test',
        binding: { attemptId: 'abc123-def456', kind: 'text', step: 'field', event: 'rejected', reason: 'selector-unavailable', tag: 'input', attributes: ['class'], closestMatchCount: 2 } }],
    };
    app.sendMessage.mockImplementation(async () => latest);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    location.hash = 'diagnostics';
    const root = document.createElement('div');
    document.body.append(root);
    try {
      await startOptions(root, app.extension);
      expect(root.querySelector('.diagnostic-stream')!.textContent).toContain('Binding target could not be selected');
      expect(root.querySelector('.diagnostic-stream')!.textContent).toContain('reason=selector-unavailable');
      latest = { ...latest, logs: [...latest.logs, { at: 1100, kind: 'binding', outcome: 'success', message: '手动绑定已保存', binding: { attemptId: 'abc123-def456', kind: 'text', step: 'confirm', event: 'saved' } }] };
      const button = root.querySelector<HTMLButtonElement>('[data-copy-diagnostics]')!;
      button.click();
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce());
      const report = writeText.mock.calls[0]![0];
      expect(report).toMatch(/^```json\n[\s\S]+\n```$/);
      expect(JSON.parse(report.slice(8, -4))).toMatchObject({
        extension: { name: 'Captcha Helper', version: '1.0.0' },
        environment: {
          browser: { name: expect.any(String) },
          engine: { name: expect.any(String) },
          platform: navigator.platform,
          language: navigator.language,
          userAgent: navigator.userAgent,
        },
        interfaceLocale: 'en',
        status: latest.status,
        formatVersion: 1,
        retention: { limit: 50, count: 2, oldestAt: 1000, newestAt: 1100 },
        bindingAttempts: [{ attemptId: 'abc123-def456', kind: 'text', result: 'insufficient' }],
        logs: latest.logs,
      });
      expect(JSON.parse(report.slice(8, -4)).generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      await vi.waitFor(() => expect(button.textContent).toBe('Copied'));
      writeText.mockRejectedValueOnce(new Error('Clipboard unavailable'));
      button.click();
      await vi.waitFor(() => expect(button.textContent).toBe('Copy failed'));
      expect(button.disabled).toBe(false);
    } finally { writeText.mockRestore(); root.remove(); location.hash = ''; }
  });

  it('shows slider result and drag geometry in local diagnostics', async () => {
    const app = harness();
    app.sendMessage.mockImplementation(async (message: { type?: string }) => message.type === 'captcha:get-model-status'
      ? {
          status: 'ready', progress: 100, message: 'ready', logs: [{
            at: 1000,
            kind: 'slider',
            outcome: 'failure',
            message: '滑块验证未通过',
            site: '2captcha.com',
            trigger: 'automatic',
            sliderState: 'failed',
            provider: 'geetest-v4',
            attemptId: 'a31f950c-4',
            challengeId: 'a31f950c',
            phase: 'outcome',
            imageSource: 'paired-background',
            localizationMethod: 'reference-difference',
            localizationScore: 72.5,
            confidenceThreshold: .68,
            alternativeImageSource: 'viewport',
            alternativeConfidence: .61,
            confidence: .72,
            durationMs: 812,
            gapX: 184.25,
            gapY: 31,
            pieceOffsetX: 7.5,
            desiredPieceOffsetX: 184.25,
            actualPieceOffsetX: 184,
            pieceErrorX: .25,
            correctionX: 1,
            imageWidth: 300,
            imageHeight: 180,
            trackWidth: 300,
            handleWidth: 40,
            scaleX: 2,
            scaleY: 2,
            startX: 20,
            requestedEndX: 196.75,
            endX: 196.75,
            releaseX: 196.75,
            plannedDragX: 176.75,
            finalDragX: 176.75,
            outcomeSequence: 'pending>failure',
          }],
        }
      : { reconciled: true });
    location.hash = 'diagnostics';
    const root = document.createElement('div');
    document.body.append(root);

    await startOptions(root, app.extension);

    expect(root.textContent).toContain('provider=geetest-v4');
    expect(root.textContent).toContain('attempt=a31f950c-4');
    expect(root.textContent).toContain('phase=outcome');
    expect(root.textContent).toContain('imageSource=paired-background');
    expect(root.textContent).toContain('method=reference-difference');
    expect(root.textContent).toContain('threshold=68%');
    expect(root.textContent).toContain('result=failed');
    expect(root.textContent).toContain('gapX=184.25');
    expect(root.textContent).toContain('pieceErrorX=0.25');
    expect(root.textContent).toContain('correctionX=1');
    expect(root.textContent).toContain('requestedEndX=196.75');
    expect(root.textContent).toContain('releaseX=196.75');
    expect(root.textContent).toContain('plannedDragX=176.75');
expect(root.textContent).toContain('observations=pending');
    root.remove();
    location.hash = '';
  });

  it('keeps shared access when narrowing static rules and rechecks explicit revocations', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS, accessMode: 'all', sliderAccessMode: 'all' });
    app.contains.mockImplementation(async details => details.origins?.includes('https://*/*') ?? false);
    await navigateBeforeMount('static');
    const root = document.createElement('div');
    await startOptions(root, app.extension);
    root.querySelector<HTMLButtonElement>('[data-mode=selected]')!.click();
    await vi.waitFor(() => expect(root.textContent).toContain('浏览器仍允许访问所有网站'));
    expect(root.textContent).toContain('滑块也在使用全局权限');
    expect(app.remove).not.toHaveBeenCalled();
    expect(app.request).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('[data-revoke-global]')!.click();
    await vi.waitFor(() => expect(root.querySelector('[data-static-status]')?.textContent).toContain('仍有全局权限'));
    expect(app.remove).toHaveBeenCalledWith({ origins: ['http://*/*', 'https://*/*'] });
    app.contains.mockResolvedValue(false);
    root.querySelector<HTMLButtonElement>('[data-revoke-global]')!.click();
    await vi.waitFor(() => expect(root.querySelector('[data-revoke-global]')).toBeNull());
    expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({ accessMode: 'selected', sliderAccessMode: 'all' });
  });

  it('discloses capture access before revoking it and preserves the control on failure', async () => {
    await navigateBeforeMount('static');
    const app = harness();
    app.contains.mockImplementation(async details => details.origins?.includes('<all_urls>') ?? false);
    app.remove.mockRejectedValueOnce(new Error('blocked'));
    const root = document.createElement('div');
    await startOptions(root, app.extension);
    expect(root.querySelector('[data-view=static]')?.textContent).toContain('跨域截图');
    expect(app.remove).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('[data-revoke-global]')!.click();
    await vi.waitFor(() => expect(root.querySelector('[data-static-status]')?.textContent).toContain('仍有全局权限'));
    expect(app.remove).toHaveBeenCalledWith({ origins: ['http://*/*', 'https://*/*', '<all_urls>'] });
    expect(root.querySelector<HTMLButtonElement>('[data-revoke-global]')?.disabled).toBe(false);
  });

  it('shows effective selected-site permissions instead of the global grant', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, {
      ...DEFAULT_SETTINGS,
      accessMode: 'selected',
      selectedSites: [{ hostname: 'portal.example.test', includeSubdomains: false }],
    });
    app.contains.mockImplementation(async (details) => details.origins.includes('https://portal.example.test/*'));
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);

    const staticView = root.querySelector('[data-view="static"]') as HTMLElement;
    expect(staticView.textContent).toContain('已授权 1/1 个指定网站');
    expect(staticView.textContent).toContain('已授权 · 仅此主机名');
    expect(staticView.textContent).not.toContain('尚未获得网站访问权限');

    root.remove();
  });

  it('lists site CAPTCHA type overrides and restores automatic detection', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, {
      ...DEFAULT_SETTINGS,
      siteRecognitionModes: [{ hostname: 'portal.example.test', mode: 'letters' }],
    });
    location.hash = 'static';
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    expect(root.textContent).toContain('为网站指定验证码类型');
    expect(root.textContent).toContain('portal.example.test');
    expect(root.textContent).toContain('纯英文');
    const disclosure = root.querySelector<HTMLDetailsElement>('#static-types')!;
    expect(disclosure.open).toBe(false);
    disclosure.open = true;
    (root.querySelector('[data-restore-mode]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({ siteRecognitionModes: [] }));
    await vi.waitFor(() => expect(root.querySelector('[data-restore-mode]')).toBeNull());
    expect(root.querySelector<HTMLDetailsElement>('#static-types')?.open).toBe(true);
    (root.querySelector<HTMLButtonElement>('[data-language="en"]'))!.click();
    await vi.waitFor(() => expect(root.querySelector('[data-language="en"]')?.getAttribute('aria-pressed')).toBe('true'));
    expect(root.querySelector<HTMLDetailsElement>('#static-types')?.open).toBe(true);
    expect(root.querySelector('#static-types')?.textContent).toContain('Every site uses automatic detection.');
    root.remove();
    location.hash = '';
  });

  it.each(['text', 'slider'] as const)('keeps the %s binding visible for a retry until deletion succeeds', async kind => {
    const app = harness();
    const scope = 'https://login.example.test/account';
    app.savedBindings.push({ kind, scope, image: '#picture', ...(kind === 'text' ? { field: '#answer' } : { handle: '#handle', track: '#track' }) });
    if (kind === 'text') app.removeBinding.mockResolvedValueOnce({ ok: false });
    else app.removeBinding.mockRejectedValueOnce(new Error('unavailable'));
    await navigateBeforeMount(kind === 'text' ? 'static' : 'slider');
    const root = document.createElement('div');
    await startOptions(root, app.extension);
    const list = `#${kind}-bindings`;
    root.querySelector<HTMLDetailsElement>(list)!.open = true;
    const button = root.querySelector<HTMLButtonElement>(`${list} [data-remove-binding]`)!;
    button.click();
    expect(button.disabled).toBe(true);
    await vi.waitFor(() => expect(button.textContent).toBe('重试删除'));
    expect(root.querySelector(`${list} [role=status]`)?.textContent).toContain('删除失败');
    expect(root.querySelector(list)?.textContent).toContain(scope);
    button.click();
    await vi.waitFor(() => expect(root.querySelector(`${list} [data-remove-binding]`)).toBeNull());
    expect(root.querySelector<HTMLDetailsElement>(list)?.open).toBe(true);
    expect(app.savedBindings).toHaveLength(0);
    location.hash = '';
  });

  it('counts local rules, bindings and records separately and links to their management pages', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS, disabledHosts: ['a.example.test'], selectedSites: [{ hostname: 'b.example.test', includeSubdomains: false }] });
    app.savedBindings.push({ kind: 'text', scope: 'https://b.example.test/login', image: '#picture', field: '#answer' });
    location.hash = 'about';
    const root = document.createElement('div');
    await startOptions(root, app.extension);
    const inventory = root.querySelector('[aria-labelledby=local-data]')!;
    expect(inventory.textContent).toContain('网站规则：2 · 手动绑定：1');
    expect(inventory.textContent).toContain('诊断记录：0');
    expect([...inventory.querySelectorAll('a')].map(a => a.hash)).toEqual(['#static', '#slider', '#diagnostics', '#static']);
    expect(inventory.textContent).not.toContain('example.test');
    location.hash = '';
  });

  it('distinguishes unreadable local data and permissions from empty lists without slider support', async () => {
    const app = harness();
    app.extension.runtime.getManifest = () => ({ version: '1.0.0', permissions: [] });
    app.sendMessage.mockResolvedValue({ ok: false });
    app.contains.mockRejectedValue(new Error('unavailable'));
    location.hash = 'about';
    const root = document.createElement('div');
    await startOptions(root, app.extension);
    const inventory = root.querySelector('[aria-labelledby=local-data]')!;
    expect(inventory.textContent).toContain('手动绑定：暂时无法读取');
    expect(inventory.textContent).toContain('诊断 · 暂时无法读取');
    expect(inventory.querySelector('a[href="#slider"]')).toBeNull();
    expect(root.querySelector('.access-controls')?.textContent).toContain('暂时无法读取');
    expect(root.querySelector('[data-revoke-global]')).toBeNull();
    location.hash = '';
  });

  it('lists saved bindings in each view and removes one by its scope', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS });
    const text = { kind: 'text', scope: 'https://login.example.test/sign-in', image: '#picture', field: '#answer' };
    const slider = { kind: 'slider', scope: 'https://verify.example.test/challenge', image: '#background', handle: '#handle', track: '#track' };
    app.savedBindings.push(text, slider);
    location.hash = 'static';
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    expect(root.querySelector('#text-bindings')?.textContent).toContain('login.example.test/sign-in');
    expect(root.querySelector('#text-bindings')?.textContent).not.toContain('verify.example.test');
    const remove = root.querySelector<HTMLButtonElement>('[data-remove-binding="text"]')!;
    expect(remove.dataset.bindingScope).toBe(text.scope);
    remove.click();
    await vi.waitFor(() => expect(app.sendMessage).toHaveBeenCalledWith({ type: 'captcha:remove-binding', kind: 'text', scope: text.scope }));
    root.querySelector<HTMLButtonElement>('[data-nav="slider"]')!.click();
    await vi.waitFor(() => expect(root.querySelector('#slider-bindings')?.textContent).toContain('verify.example.test/challenge'));
    expect(root.querySelector('#slider-bindings')?.textContent).not.toContain('login.example.test');
    root.remove();
    location.hash = '';
  });

  it('configures slider handling globally or for selected sites from Slider settings', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS, accessMode: 'selected', sliderAccessMode: 'selected' });
    location.hash = 'slider';
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    expect(root.querySelector('[data-view="slider"]:not([hidden]) h1')?.textContent).toBe('滑块验证码 Beta');
    expect(root.querySelector('[data-slider-mode="selected"]')?.getAttribute('aria-pressed')).toBe('true');
    (root.querySelector('[data-slider-mode="all"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(app.request).toHaveBeenCalledWith({ origins: ['http://*/*', 'https://*/*'] }));
    await vi.waitFor(() => expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({ sliderAccessMode: 'all' }));
    (root.querySelector('[data-slider-mode="selected"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({ sliderAccessMode: 'selected' }));
    root.remove();
    location.hash = '';
  });

  it('saves the automatic-fill confidence the user drags to, and disables it while automatic filling is off', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS, onboardingComplete: true });
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    const input = root.querySelector<HTMLInputElement>('#settings-auto-fill-confidence')!;
    expect([input.min, input.max, input.value]).toEqual(['80', '99', '95']);
    expect(input.getAttribute('aria-valuetext')).toBe('95%');
    expect(root.querySelector('output[for="settings-auto-fill-confidence"]')?.textContent).toBe('95%');
    expect(input.disabled).toBe(false);
    input.value = '84';
    input.dispatchEvent(new Event('input'));
    expect(root.querySelector('output[for="settings-auto-fill-confidence"]')?.textContent).toBe('84%');
    expect(input.getAttribute('aria-valuetext')).toBe('84%');
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({ autoFillConfidence: .84 }));
    const autoFill = root.querySelector<HTMLInputElement>('#settings-auto-fill')!;
    autoFill.checked = false;
    autoFill.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(root.querySelector<HTMLInputElement>('#settings-auto-fill-confidence')?.disabled).toBe(true));
    root.querySelector<HTMLInputElement>('#settings-auto-fill')!.checked = true;
    root.querySelector<HTMLInputElement>('#settings-auto-fill')!.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(root.querySelector<HTMLInputElement>('#settings-auto-fill-confidence')?.disabled).toBe(false));
    root.remove();
  });

  it.each([true, false])('opens the requested guide while preserving preferences (slider support: %s)', async (sliderSupported) => {
    const app = harness();
    app.extension.runtime.getManifest = () => ({ version: '1.4.0', permissions: sliderSupported ? ['debugger'] : [] });
    const settings = { ...DEFAULT_SETTINGS, autoFill: false, copyOnNoField: true, onboardingComplete: true, lastSeenUpgradeGuide: '1.3.3' };
    app.values.set(SETTINGS_STORAGE_KEY, settings);
    const navigate = vi.fn();
    const createTab = vi.fn(async () => undefined);
    app.extension.tabs = { create: createTab };
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension, navigate);
    (root.querySelector('[data-open-guide="welcome"]') as HTMLButtonElement).click();
    expect(createTab).toHaveBeenCalledWith({ url: 'chrome-extension://test/onboarding.html?flow=welcome' });
    if (sliderSupported) {
      (root.querySelector('[data-open-guide="slider"]') as HTMLButtonElement).click();
      expect(createTab).toHaveBeenLastCalledWith({ url: 'chrome-extension://test/onboarding.html?flow=slider' });
    } else {
      expect(root.querySelector('[data-open-guide="slider"]')).toBeNull();
    }
    expect(navigate).not.toHaveBeenCalled();
    expect(app.request).not.toHaveBeenCalled();
    expect(app.values.get(SETTINGS_STORAGE_KEY)).toEqual(settings);
    root.remove();
  });

  it.each(['all', 'selected'] as const)('restores a disabled slider site from %s mode settings', async (sliderAccessMode) => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS, sliderAccessMode, sliderDisabledHosts: ['login.example.test'] });
    location.hash = 'slider';
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    expect(root.querySelector('#slider-disabled-title')?.textContent).toBe('已禁用网站');
    (root.querySelector('[data-restore-slider="login.example.test"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({
      accessMode: 'selected',
      sliderAccessMode,
      sliderDisabledHosts: [],
      sliderEnabledHosts: ['login.example.test'],
    }));
    expect(app.request).toHaveBeenCalledWith({ origins: ['http://login.example.test/*', 'https://login.example.test/*'] });
    await vi.waitFor(() => expect(root.querySelector('[data-restore-slider]')).toBeNull());
    root.remove();
    location.hash = '';
  });

  it('shows the Star reminder in About without a dismiss button', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, { ...DEFAULT_SETTINGS, onboardingComplete: true });
    location.hash = 'about';
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    const prompt = root.querySelector<HTMLElement>('[data-star-prompt]')!;
    expect(prompt.textContent).toContain('在 GitHub 上给个 Star');
    expect(prompt.querySelector<HTMLAnchorElement>('.star-prompt-link')?.href).toBe('https://github.com/hongshuo-wang/local-captcha-solver');
    expect(prompt.querySelector('.page-icon.icon-star')).not.toBeNull();
    expect(prompt.querySelector('[data-dismiss-star-prompt]')).toBeNull();
    expect(root.querySelector('[data-view="about"]')?.textContent).toContain('AGPL-3.0 许可证');
    expect(app.request).not.toHaveBeenCalled();
    root.remove();
    location.hash = '';
  });

  it('configures the automatic activation scope with per-site overrides and remembered sites', async () => {
    const app = harness();
    app.values.set(SETTINGS_STORAGE_KEY, {
      ...DEFAULT_SETTINGS,
      sliderActivationPolicy: 'known',
      sliderActivationOverrides: [{ hostname: 'portal.example.test', policy: 'all' }],
      sliderActivationBlockedHosts: ['legacy.example.test'],
    });
    location.hash = 'slider';
    const root = document.createElement('div');
    document.body.append(root);
    await startOptions(root, app.extension);
    expect(root.querySelector('#settings-slider-activation')?.textContent).toContain('仅已知验证组件');
    expect(root.textContent).toContain('portal.example.test');
    expect(root.textContent).toContain('legacy.example.test');

    const select = root.querySelector('#settings-slider-activation') as HTMLSelectElement;
    select.value = 'never';
    select.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({ sliderActivationPolicy: 'never' }));

    (root.querySelector('[data-remove-activation-override="portal.example.test"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({ sliderActivationOverrides: [] }));
    (root.querySelector('[data-unblock-activation="legacy.example.test"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(app.values.get(SETTINGS_STORAGE_KEY)).toMatchObject({ sliderActivationBlockedHosts: [] }));
    root.remove();
    location.hash = '';
  });
});
