import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/platform/settings-store';
import { bindingScope } from '../../src/platform/binding-store';

const listener = vi.fn();
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.resetModules(); vi.unstubAllGlobals(); listener.mockReset(); document.body.innerHTML = ''; });
const statusHost = () => document.querySelector<HTMLElement>('[data-local-captcha-status]');
const statusText = () => statusHost()?.shadowRoot?.textContent ?? '';
describe('content runtime messages', () => {
  it('responds to slider discovery through callback-only Chromium messaging', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({ sendMessage: vi.fn(), onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => unknown;
    const response = vi.fn();

    expect(handle({ type: 'captcha:slider-discover' }, {}, response)).toBe(true);
    await vi.waitFor(() => expect(response).toHaveBeenCalledWith({ state: 'not-found' }));
  });

  it('selects an exact CAPTCHA frame URL when several visible frames share its origin', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<iframe></iframe><iframe></iframe>';
    const frames = [...document.querySelectorAll('iframe')];
    Object.defineProperty(frames[0], 'src', { configurable: true, value: 'https://rmc.bytedance.com/account/help' });
    Object.defineProperty(frames[1], 'src', { configurable: true, value: 'https://rmc.bytedance.com/verifycenter/captcha/v2?token=secret#step' });
    frames[0]!.getBoundingClientRect = () => ({ x: 10, y: 20, left: 10, top: 20, right: 310, bottom: 220, width: 300, height: 200, toJSON: () => ({}) });
    frames[1]!.getBoundingClientRect = () => ({ x: 340, y: 120, left: 340, top: 120, right: 740, bottom: 420, width: 400, height: 300, toJSON: () => ({}) });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({ sendMessage: vi.fn(), onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;

    await expect(handle({
      type: 'captcha:slider-frame-offset',
      frameUrl: 'https://rmc.bytedance.com/verifycenter/captcha/v2?token=secret',
    })).resolves.toEqual({ x: 340, y: 120, viewportWidth: innerWidth, viewportHeight: innerHeight });
  });

  it('does not initialize duplicate injected content runtimes in one frame', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    const onMessage = { addListener: vi.fn() };
    vi.stubGlobal('browser', {
      runtime: { onMessage, sendMessage: vi.fn() },
      i18n: { getUILanguage: () => 'zh-CN' },
      storage: { local: { get: vi.fn(async () => ({})) }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
    });
    const { default: contentScript } = await import('../../entrypoints/content');
    const context = {} as NonNullable<Parameters<typeof contentScript.main>[0]>;
    contentScript.main(context);
    contentScript.main(context);
    expect(onMessage.addListener).toHaveBeenCalledOnce();
    const documentWithCleanup = document as Document & { __localCaptchaShortcutCleanup?: () => void };
    documentWithCleanup.__localCaptchaShortcutCleanup?.();
    delete documentWithCleanup.__localCaptchaShortcutCleanup;
  });

  it('guards unknown messages and distinguishes zero from ambiguous visible image matches', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const sendMessage = vi.fn(async () => undefined);
    createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => unknown;
    expect(handle({ type: 'unknown' })).toBeUndefined(); await expect(handle({ type: 'captcha:context-image', srcUrl: 'missing' })).resolves.toEqual({ state: 'no_candidate' });
    document.body.innerHTML = '<img src="https://example.test/captcha"><img hidden src="https://example.test/captcha"><img src="https://example.test/captcha">';
    await expect(handle({ type: 'captcha:context-image', srcUrl: 'https://example.test/captcha' })).resolves.toMatchObject({ state: 'ambiguous_image', candidateIds: expect.any(Array) });
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'captcha:record-activity', outcome: 'failed', diagnostic: { trigger: 'context', reason: 'no_candidate' } }));
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'captcha:record-activity', outcome: 'failed', diagnostic: { trigger: 'context', reason: 'ambiguous_image' } }));
    await handle({ type: 'captcha:recognize-page' });
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'captcha:record-activity', outcome: 'failed', diagnostic: { trigger: 'explicit', reason: 'no_candidate' } }));
  });
  it('resolves one visible context image even when a hidden duplicate exists', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value); document.body.innerHTML = '<img src="data:image/png;base64,AQ=="><img hidden src="data:image/png;base64,AQ==">';
    const { createRuntimeContent } = await import('../../entrypoints/content'); createRuntimeContent({ sendMessage: vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize' ? [{ mode: 'digits', text: '1', confidence: .9 }] : undefined), onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    await expect(handle({ type: 'captcha:context-image', srcUrl: 'data:image/png;base64,AQ==' })).resolves.toMatchObject({ state: 'no_field' });
  });
  it('recognizes the best page candidate from the popup command without enabling automation', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<form><img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input id="answer" aria-label="captcha"></form>';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'digits', text: '2468', confidence: .96 }]
      : message.type === 'captcha:get-model-status' ? { status: 'ready' } : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;

    await expect(handle({ type: 'captcha:recognize-page' })).resolves.toMatchObject({ state: 'filled', fillValue: '2468' });
    expect((document.querySelector('#answer') as HTMLInputElement).value).toBe('2468');
  });
  it('falls back to automatic detection when a saved binding no longer matches the page', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<form><img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input id="answer" aria-label="captcha"></form>';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'digits', text: '2468', confidence: .96 }]
      : message.type === 'captcha:get-model-status' ? { status: 'ready' } : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      bindings: { read: async () => [{ kind: 'text', scope: bindingScope(location.href), image: 'img#gone', field: 'input#gone' }], subscribe: () => () => undefined },
      onMessage: { addListener: listener },
    });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    await new Promise((resolve) => setTimeout(resolve, 0));

    await expect(handle({ type: 'captcha:recognize-page' })).resolves.toMatchObject({ state: 'filled', fillValue: '2468' });
    expect((document.querySelector('#answer') as HTMLInputElement).value).toBe('2468');
  });
  it('explains a stale binding instead of reporting nothing when no candidate remains', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<p>No CAPTCHA here</p>';
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage: vi.fn(async () => undefined),
      uiLanguage: 'zh-CN',
      bindings: { read: async () => [{ kind: 'text', scope: bindingScope(location.href), image: 'img#gone', field: 'input#gone' }], subscribe: () => () => undefined },
      onMessage: { addListener: listener },
    });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    await new Promise((resolve) => setTimeout(resolve, 0));

    await expect(handle({ type: 'captcha:recognize-page' })).resolves.toEqual({ state: 'no_candidate' });
    await vi.waitFor(() => expect(statusText()).toContain('请重新绑定'));
  });
  it('starts automatic observation only after an explicit enable message and stops it on disable', async () => {
    vi.useFakeTimers(); vi.stubGlobal('defineContentScript', (value: unknown) => value); document.body.innerHTML = '<img alt="captcha" width="120" height="40">';
    const { createRuntimeContent } = await import('../../entrypoints/content'); createRuntimeContent({ sendMessage: vi.fn(), onMessage: { addListener: listener } }); const handle = listener.mock.calls[0]?.[0] as (message: unknown) => unknown;
    await expect(handle({ type: 'captcha:get-status' })).resolves.toEqual({ enabled: false }); await expect(handle({ type: 'captcha:auto-enable' })).resolves.toEqual({ enabled: true }); await expect(handle({ type: 'captcha:auto-disable' })).resolves.toEqual({ enabled: false }); vi.useRealTimers();
  });
  it('treats trusted wheel input as active user control for slider automation', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({ sendMessage: vi.fn(), onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    const wheel = new WheelEvent('wheel', { bubbles: true, deltaY: 120 });
    Object.defineProperty(wheel, 'isTrusted', { configurable: true, value: true });
    window.dispatchEvent(wheel);
    await expect(handle({ type: 'captcha:slider-user-active' })).resolves.toMatchObject({ active: true, kind: 'wheel' });
  });
  it('does not show takeover feedback when a visible slider is idle', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<div data-slider-captcha><img data-slider-image><div data-slider-track></div><button data-slider-handle>drag</button></div>';
    const imageElement = document.querySelector<HTMLElement>('[data-slider-image]')!;
    const trackElement = document.querySelector<HTMLElement>('[data-slider-track]')!;
    const handleElement = document.querySelector<HTMLElement>('[data-slider-handle]')!;
    imageElement.getBoundingClientRect = () => ({ left: 40, top: 20, right: 300, bottom: 120, width: 260, height: 100, x: 40, y: 20, toJSON: () => ({}) });
    trackElement.getBoundingClientRect = () => ({ left: 40, top: 130, right: 300, bottom: 170, width: 260, height: 40, x: 40, y: 130, toJSON: () => ({}) });
    handleElement.getBoundingClientRect = () => ({ left: 40, top: 124, right: 92, bottom: 176, width: 52, height: 52, x: 40, y: 124, toJSON: () => ({}) });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage: vi.fn(),
      onMessage: { addListener: listener },
      settings: { read: async () => ({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] }), subscribe: () => vi.fn() },
    });
    await Promise.resolve();
    const event = new WheelEvent('wheel', { bubbles: true, deltaY: 100 });
    Object.defineProperty(event, 'isTrusted', { configurable: true, value: true });
    window.dispatchEvent(event);
    expect(statusText()).not.toContain('已暂停自动拖动');
    expect(statusHost()?.shadowRoot?.querySelector('.slider-highlight')).toBeFalsy();
  });
  it('does not treat an armed automation activation click as user input', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<button class="geetest_btn_click">verify</button>';
    const activator = document.querySelector<HTMLElement>('.geetest_btn_click')!;
    activator.getBoundingClientRect = () => ({ left: 40, top: 30, right: 300, bottom: 80, width: 260, height: 50, x: 40, y: 30, toJSON: () => ({}) });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage: vi.fn(),
      onMessage: { addListener: listener },
      settings: { read: async () => ({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] }), subscribe: () => vi.fn() },
    });
    await Promise.resolve();
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    await expect(handle({ type: 'captcha:slider-automation-press' })).resolves.toEqual({ armed: true });
    const activation = new PointerEvent('pointerdown', { bubbles: true });
    Object.defineProperty(activation, 'isTrusted', { configurable: true, value: true });
    activator.dispatchEvent(activation);
    expect(statusText()).not.toContain('已暂停自动拖动');
  });
  it('does not treat an armed automation press as applying to an ancestor page target', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<button class="geetest_btn_click">verify</button>';
    const activator = document.querySelector<HTMLElement>('.geetest_btn_click')!;
    activator.getBoundingClientRect = () => ({ left: 40, top: 30, right: 300, bottom: 80, width: 260, height: 50, x: 40, y: 30, toJSON: () => ({}) });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({ sendMessage: vi.fn(), onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    await expect(handle({ type: 'captcha:slider-automation-press' })).resolves.toEqual({ armed: true });
    const userClick = new PointerEvent('pointerdown', { bubbles: true });
    Object.defineProperty(userClick, 'isTrusted', { configurable: true, value: true });
    document.body.dispatchEvent(userClick);
    await expect(handle({ type: 'captcha:slider-user-active' })).resolves.toMatchObject({ active: true, kind: 'pointerdown' });
  });
  it('records the armed move the frame received and clears it on read', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<div class="captcha-slider-btn"><svg class="captcha-slider-icon"><path></path></svg></div>';
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({ sendMessage: vi.fn(), onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    await expect(handle({ type: 'captcha:slider-automation-press', x: 616, y: 300 })).resolves.toMatchObject({ armed: true });
    const move = new PointerEvent('pointermove', { bubbles: true });
    Object.defineProperty(move, 'isTrusted', { configurable: true, value: true });
    Object.defineProperty(move, 'clientX', { configurable: true, value: 610 });
    Object.defineProperty(move, 'clientY', { configurable: true, value: 296 });
    document.querySelector('path')!.dispatchEvent(move);
    await expect(handle({ type: 'captcha:slider-input-record' })).resolves.toEqual({ input: { type: 'pointermove', x: 610, y: 296, target: 'body>div.captcha-slider-btn>svg.captcha-slider-icon>path' } });
    await expect(handle({ type: 'captcha:slider-input-record' })).resolves.toEqual({ input: undefined });
  });
  it('trusts an armed automation press that lands outside the detected handle', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<div class="bytedance-slider-overlay"></div>';
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({ sendMessage: vi.fn(), onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    const overlay = document.querySelector<HTMLElement>('.bytedance-slider-overlay')!;
    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = () => overlay;
    await expect(handle({ type: 'captcha:slider-automation-press', x: 616, y: 300 })).resolves.toMatchObject({ armed: true, target: expect.stringContaining('div.bytedance-slider-overlay') });
    const press = new PointerEvent('pointerdown', { bubbles: true });
    Object.defineProperty(press, 'isTrusted', { configurable: true, value: true });
    Object.defineProperty(press, 'clientX', { configurable: true, value: 614 });
    Object.defineProperty(press, 'clientY', { configurable: true, value: 302 });
    document.querySelector('.bytedance-slider-overlay')!.dispatchEvent(press);
    await expect(handle({ type: 'captcha:slider-user-active' })).resolves.toEqual({ active: false });
    const away = new PointerEvent('pointerdown', { bubbles: true });
    Object.defineProperty(away, 'isTrusted', { configurable: true, value: true });
    Object.defineProperty(away, 'clientX', { configurable: true, value: 80 });
    Object.defineProperty(away, 'clientY', { configurable: true, value: 90 });
    document.body.dispatchEvent(away);
    await expect(handle({ type: 'captcha:slider-user-active' })).resolves.toMatchObject({ active: true, kind: 'pointerdown' });
    document.elementFromPoint = originalElementFromPoint;
  });
  it('ignores an injected manual slider press even when automatic slider mode is disabled', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<button class="geetest_btn_click">verify</button>';
    const activator = document.querySelector<HTMLElement>('.geetest_btn_click')!;
    activator.getBoundingClientRect = () => ({ left: 40, top: 30, right: 300, bottom: 80, width: 260, height: 50, x: 40, y: 30, toJSON: () => ({}) });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({ sendMessage: vi.fn(), onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    await expect(handle({ type: 'captcha:slider-automation-press' })).resolves.toEqual({ armed: true });
    const injectedPress = new PointerEvent('pointerdown', { bubbles: true });
    Object.defineProperty(injectedPress, 'isTrusted', { configurable: true, value: true });
    activator.dispatchEvent(injectedPress);
    await expect(handle({ type: 'captcha:slider-user-active' })).resolves.toEqual({ active: false });
  });
  it('automatically requests one run for a collapsed slider on an explicitly enabled site', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    let pageFocused = false;
    vi.spyOn(document, 'hasFocus').mockImplementation(() => pageFocused);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.body.innerHTML = '<button class="geetest_btn_click" style="display:block;visibility:visible;opacity:1">Click to verify</button>';
    const activator = document.querySelector<HTMLElement>('.geetest_btn_click')!;
    activator.getBoundingClientRect = () => ({ x: 40, y: 30, left: 40, top: 30, right: 300, bottom: 80, width: 260, height: 50, toJSON: () => ({}) });
    let finishRun!: () => void;
    const pendingRun = new Promise<{ state: 'success' }>((resolve) => { finishRun = () => resolve({ state: 'success' }); });
    const sendMessage = vi.fn((message: { type: string }) => message.type === 'captcha:slider-auto-run' ? pendingRun : Promise.resolve(undefined));
    let updateSettings!: (settings: unknown) => void;
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] }),
        subscribe: (subscriber) => { updateSettings = subscriber; return () => undefined; },
      },
    });

    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] });
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(500);
    expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:slider-auto-run')).toHaveLength(0);
    pageFocused = true;
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(250);
    expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:slider-auto-run')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(250);
    await Promise.resolve();
    await Promise.resolve();
    expect(sendMessage).toHaveBeenCalledWith({ type: 'captcha:slider-auto-run', revision: 'activatable|geetest-v4|40:30:260:50' });
    expect(statusText()).not.toContain('正在拖动');
    const unrelatedInput = new PointerEvent('pointerdown', { bubbles: true });
    Object.defineProperty(unrelatedInput, 'isTrusted', { configurable: true, value: true });
    document.body.dispatchEvent(unrelatedInput);
    expect(statusText()).not.toContain('已暂停自动拖动');
    await vi.advanceTimersByTimeAsync(1200);
    const interruption = new WheelEvent('wheel', { bubbles: true, deltaY: 100 });
    Object.defineProperty(interruption, 'isTrusted', { configurable: true, value: true });
    activator.dispatchEvent(interruption);
    expect(statusText()).toContain('已暂停自动拖动');
    expect(statusHost()?.shadowRoot?.querySelector('.slider-highlight')).toBeTruthy();
    expect(statusHost()?.style.pointerEvents).toBe('none');
    await vi.advanceTimersByTimeAsync(1200);
    expect(statusHost()?.shadowRoot?.querySelector('.slider-highlight')).toBeFalsy();
    activator.classList.add('changed-once');
    await vi.advanceTimersByTimeAsync(500);
    expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:slider-auto-run')).toHaveLength(1);

    finishRun();
    await pendingRun;
    await Promise.resolve();
    expect(statusHost()).toBeNull();
    const unrelatedClick = new PointerEvent('pointerdown', { bubbles: true });
    Object.defineProperty(unrelatedClick, 'isTrusted', { configurable: true, value: true });
    document.body.dispatchEvent(unrelatedClick);
    expect(statusText()).not.toContain('已暂停自动拖动');
    activator.classList.add('changed-twice');
    await vi.advanceTimersByTimeAsync(500);
    expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:slider-auto-run')).toHaveLength(1);

    const activation = new PointerEvent('pointerdown', { bubbles: true });
    Object.defineProperty(activation, 'isTrusted', { configurable: true, value: true });
    activator.dispatchEvent(activation);
    expect(statusText()).not.toContain('已暂停自动拖动');
    activator.classList.add('user-opened-new-challenge');
    await vi.advanceTimersByTimeAsync(1_200);
    await Promise.resolve();
    expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:slider-auto-run')).toHaveLength(2);
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [] });
  });

  it('skips automatic activation for generic verification buttons under the default policy and stays silent when blocked', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    let pageFocused = false;
    vi.spyOn(document, 'hasFocus').mockImplementation(() => pageFocused);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.body.innerHTML = '<button style="display:block;visibility:visible;opacity:1">发送验证码</button>';
    const activator = document.querySelector<HTMLElement>('button')!;
    activator.getBoundingClientRect = () => ({ x: 40, y: 30, left: 40, top: 30, right: 300, bottom: 80, width: 260, height: 50, toJSON: () => ({}) });
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:slider-auto-run' ? { state: 'policy-blocked' } : undefined);
    let updateSettings!: (settings: unknown) => void;
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] }),
        subscribe: (subscriber) => { updateSettings = subscriber; return () => undefined; },
      },
    });

    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] });
    await Promise.resolve();
    pageFocused = true;
    window.dispatchEvent(new Event('focus'));
    for (let scan = 0; scan < 4; scan += 1) await vi.advanceTimersByTimeAsync(250);
    for (let flush = 0; flush < 10; flush += 1) await Promise.resolve();
    expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:slider-auto-run')).toHaveLength(0);
    expect(statusText()).not.toContain('正在拖动');

    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname], sliderActivationPolicy: 'all' });
    await Promise.resolve();
    window.dispatchEvent(new Event('focus'));
    for (let scan = 0; scan < 4; scan += 1) await vi.advanceTimersByTimeAsync(250);
    for (let flush = 0; flush < 10; flush += 1) await Promise.resolve();
    expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:slider-auto-run')).toHaveLength(1);
    expect(statusText()).not.toContain('正在拖动');
    expect(statusText()).not.toContain('滑块已变化');
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [] });
  });

  it('runs a later challenge at the same position after the completed challenge disappears', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    vi.spyOn(document, 'hasFocus').mockImplementation(() => true);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.body.innerHTML = '<button class="geetest_btn_click">Click to verify</button>';
    const activator = document.querySelector<HTMLElement>('.geetest_btn_click')!;
    activator.getBoundingClientRect = () => ({ x: 40, y: 30, left: 40, top: 30, right: 300, bottom: 80, width: 260, height: 50, toJSON: () => ({}) });
    let runs = 0;
    const sendMessage = vi.fn(async (message: { type: string }) => {
      if (message.type !== 'captcha:slider-auto-run') return undefined;
      runs += 1;
      return { state: 'success' };
    });
    let updateSettings!: (settings: unknown) => void;
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] }),
        subscribe: (subscriber) => { updateSettings = subscriber; return () => undefined; },
      },
    });
    const handleMessage = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] });

    await vi.advanceTimersByTimeAsync(500);
    for (let flush = 0; flush < 10; flush += 1) await Promise.resolve();
    expect(runs).toBe(1);
    expect(statusHost()).toBeNull();

    activator.remove();
    await expect(handleMessage({ type: 'captcha:slider-discover' })).resolves.toEqual({ state: 'not-found' });
    await expect(handleMessage({ type: 'captcha:slider-presence' })).resolves.toEqual({ present: false });
    window.dispatchEvent(new Event('focus'));
    for (let scan = 0; scan < 4; scan += 1) await vi.advanceTimersByTimeAsync(250);
    expect(runs).toBe(1);

    document.body.append(activator);
    await expect(handleMessage({ type: 'captcha:slider-discover' })).resolves.toMatchObject({ state: 'activatable' });
    await expect(handleMessage({ type: 'captcha:slider-presence' })).resolves.toEqual({ present: true });
    window.dispatchEvent(new Event('focus'));
    for (let scan = 0; scan < 4 && runs === 1; scan += 1) await vi.advanceTimersByTimeAsync(250);
    for (let flush = 0; flush < 4; flush += 1) await Promise.resolve();
    expect(runs).toBe(2);
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [] });
  });

  it('does not rerun an expanded challenge after its activator flow succeeds', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    vi.spyOn(document, 'hasFocus').mockImplementation(() => true);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.body.innerHTML = '<button class="geetest_btn_click">Click to verify</button>';
    const activator = document.querySelector<HTMLElement>('.geetest_btn_click')!;
    activator.getBoundingClientRect = () => ({ x: 40, y: 30, left: 40, top: 30, right: 300, bottom: 80, width: 260, height: 50, toJSON: () => ({}) });
    let finishRun!: (result: { state: 'success'; challengeRevision: string }) => void;
    const pendingRun = new Promise<{ state: 'success'; challengeRevision: string }>((resolve) => { finishRun = resolve; });
    let runs = 0;
    const sendMessage = vi.fn((message: { type: string }) => {
      if (message.type !== 'captcha:slider-auto-run') return Promise.resolve(undefined);
      runs += 1;
      return pendingRun;
    });
    let updateSettings!: (settings: unknown) => void;
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] }),
        subscribe: (subscriber) => { updateSettings = subscriber; return () => undefined; },
      },
    });
    const handleMessage = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] });
    await vi.advanceTimersByTimeAsync(500);
    expect(runs).toBe(1);

    document.body.innerHTML = '<div data-slider-captcha><div data-slider-image></div><div data-slider-track></div><button data-slider-handle></button></div>';
    const root = document.querySelector<HTMLElement>('[data-slider-captcha]')!;
    const image = document.querySelector<HTMLElement>('[data-slider-image]')!;
    const track = document.querySelector<HTMLElement>('[data-slider-track]')!;
    const handle = document.querySelector<HTMLElement>('[data-slider-handle]')!;
    root.getBoundingClientRect = () => ({ x: 40, y: 20, left: 40, top: 20, right: 300, bottom: 176, width: 260, height: 156, toJSON: () => ({}) });
    image.getBoundingClientRect = () => ({ x: 40, y: 20, left: 40, top: 20, right: 300, bottom: 120, width: 260, height: 100, toJSON: () => ({}) });
    track.getBoundingClientRect = () => ({ x: 40, y: 130, left: 40, top: 130, right: 300, bottom: 170, width: 260, height: 40, toJSON: () => ({}) });
    handle.getBoundingClientRect = () => ({ x: 40, y: 124, left: 40, top: 124, right: 92, bottom: 176, width: 52, height: 52, toJSON: () => ({}) });
    const discovery = await handleMessage({ type: 'captcha:slider-discover' }) as { state: 'ready'; challenge: { revision: string } };
    expect(discovery.state).toBe('ready');
    finishRun({ state: 'success', challengeRevision: discovery.challenge.revision });
    await pendingRun;
    for (let flush = 0; flush < 6; flush += 1) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(750);

    expect(runs).toBe(1);
    expect(statusHost()).toBeNull();
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [] });
  });

  it('shows a low-confidence slider notice instead of silently disappearing after taking over a ready slider', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    vi.spyOn(document, 'hasFocus').mockImplementation(() => true);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.body.innerHTML = '<div data-slider-captcha><div data-slider-image></div><div data-slider-track></div><button data-slider-handle></button></div>';
    const root = document.querySelector<HTMLElement>('[data-slider-captcha]')!;
    const image = document.querySelector<HTMLElement>('[data-slider-image]')!;
    const track = document.querySelector<HTMLElement>('[data-slider-track]')!;
    const handle = document.querySelector<HTMLElement>('[data-slider-handle]')!;
    root.getBoundingClientRect = () => ({ x: 40, y: 20, left: 40, top: 20, right: 300, bottom: 176, width: 260, height: 156, toJSON: () => ({}) });
    image.getBoundingClientRect = () => ({ x: 40, y: 20, left: 40, top: 20, right: 300, bottom: 120, width: 260, height: 100, toJSON: () => ({}) });
    track.getBoundingClientRect = () => ({ x: 40, y: 130, left: 40, top: 130, right: 300, bottom: 170, width: 260, height: 40, toJSON: () => ({}) });
    handle.getBoundingClientRect = () => ({ x: 40, y: 124, left: 40, top: 124, right: 92, bottom: 176, width: 52, height: 52, toJSON: () => ({}) });
    let runs = 0;
    const sendMessage = vi.fn(async (message: { type: string; revision?: string }) => {
      if (message.type !== 'captcha:slider-auto-run') return undefined;
      runs += 1;
      return { state: 'low-confidence', confidence: 0.42 };
    });
    let updateSettings!: (settings: unknown) => void;
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] }),
        subscribe: (subscriber) => { updateSettings = subscriber; return () => undefined; },
      },
    });
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] });
    await vi.advanceTimersByTimeAsync(750);
    for (let flush = 0; flush < 6; flush += 1) await Promise.resolve();

    expect(runs).toBe(1);
    expect(statusText()).toContain('请手动完成');
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [] });
  });

  it('waits for a rejected challenge to refresh before running again', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    vi.spyOn(document, 'hasFocus').mockImplementation(() => true);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.body.innerHTML = '<button class="geetest_btn_click">Click to verify</button>';
    const activator = document.querySelector<HTMLElement>('.geetest_btn_click')!;
    let left = 40;
    activator.getBoundingClientRect = () => ({ x: left, y: 30, left, top: 30, right: left + 260, bottom: 80, width: 260, height: 50, toJSON: () => ({}) });
    let runs = 0;
    const sendMessage = vi.fn(async (message: { type: string }) => {
      if (message.type !== 'captcha:slider-auto-run') return undefined;
      runs += 1;
      return runs === 1 ? { state: 'failed', reason: 'challenge-rejected', challengeRevision: 'expanded-challenge' } : { state: 'success' };
    });
    let updateSettings!: (settings: unknown) => void;
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] }),
        subscribe: (subscriber) => { updateSettings = subscriber; return () => undefined; },
      },
    });
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] });

    await vi.advanceTimersByTimeAsync(500);
    expect(runs).toBe(1);
    for (let scan = 0; scan < 8; scan += 1) await vi.advanceTimersByTimeAsync(250);
    expect(runs).toBe(1);

    left = 70;
    activator.classList.add('refreshed');
    for (let scan = 0; scan < 4 && runs === 1; scan += 1) await vi.advanceTimersByTimeAsync(250);
    expect(runs).toBe(2);
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [] });
  });

  it('retries the same challenge after a user interruption finishes', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    let pageFocused = true;
    vi.spyOn(document, 'hasFocus').mockImplementation(() => pageFocused);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.body.innerHTML = '<button class="geetest_btn_click">Click to verify</button>';
    const activator = document.querySelector<HTMLElement>('.geetest_btn_click')!;
    activator.getBoundingClientRect = () => ({ x: 40, y: 30, left: 40, top: 30, right: 300, bottom: 80, width: 260, height: 50, toJSON: () => ({}) });
    let releaseFirst!: (result: { state: 'uncertain' }) => void;
    const firstRun = new Promise<{ state: 'uncertain' }>((resolve) => { releaseFirst = resolve; });
    let runs = 0;
    const sendMessage = vi.fn((message: { type: string }) => {
      if (message.type !== 'captcha:slider-auto-run') return Promise.resolve(undefined);
      runs += 1;
      return runs === 1 ? firstRun : Promise.resolve({ state: 'success' });
    });
    let updateSettings!: (settings: unknown) => void;
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] }),
        subscribe: (subscriber) => { updateSettings = subscriber; return () => undefined; },
      },
    });
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] });
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(500);
    await Promise.resolve();
    expect(runs).toBe(1);

    const interruption = new WheelEvent('wheel', { bubbles: true, deltaY: 120 });
    Object.defineProperty(interruption, 'isTrusted', { configurable: true, value: true });
    activator.dispatchEvent(interruption);
    releaseFirst({ state: 'uncertain' });
    await firstRun;
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(1200);
    await Promise.resolve();
    await Promise.resolve();

    expect(runs).toBe(2);
    expect(statusHost()).toBeNull();
    pageFocused = false;
  });
  it.each(['selected', 'all'] as const)('stops a disabled slider and ignores its pending result in %s mode', async (sliderAccessMode) => {
    vi.useFakeTimers();
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    vi.spyOn(document, 'hasFocus').mockImplementation(() => true);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.body.innerHTML = '<button class="geetest_btn_click">Click to verify</button>';
    const activator = document.querySelector<HTMLElement>('.geetest_btn_click')!;
    activator.getBoundingClientRect = () => ({ x: 40, y: 30, left: 40, top: 30, right: 300, bottom: 80, width: 260, height: 50, toJSON: () => ({}) });
    let release!: (result: { state: 'success' }) => void;
    const pending = new Promise<{ state: 'success' }>((resolve) => { release = resolve; });
    const sendMessage = vi.fn((message: { type: string }) => message.type === 'captcha:slider-auto-run' ? pending : Promise.resolve(undefined));
    const settings = { ...DEFAULT_SETTINGS, sliderAccessMode, sliderEnabledHosts: [location.hostname] };
    let updateSettings!: (settings: unknown) => void;
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => settings,
        subscribe: (subscriber) => { updateSettings = subscriber; return () => undefined; },
      },
    });
    updateSettings(settings);
    await vi.advanceTimersByTimeAsync(500);
    await Promise.resolve();
    expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:slider-auto-run')).toHaveLength(1);
    updateSettings({ ...settings, sliderEnabledHosts: [], sliderDisabledHosts: [location.hostname] });
    release({ state: 'success' });
    await pending;
    await Promise.resolve();
    activator.style.left = '50px';
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:slider-auto-run')).toHaveLength(1);
    expect(statusText()).not.toContain('滑块已自动完成');
  });
  it('does not mark a challenge refreshed during an older run as already attempted', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    vi.spyOn(document, 'hasFocus').mockImplementation(() => true);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.body.innerHTML = '<button class="geetest_btn_click">Click to verify</button>';
    const activator = document.querySelector<HTMLElement>('.geetest_btn_click')!;
    let left = 40;
    activator.getBoundingClientRect = () => ({ x: left, y: 30, left, top: 30, right: left + 260, bottom: 80, width: 260, height: 50, toJSON: () => ({}) });
    let finishFirst!: (result: { state: 'uncertain' }) => void;
    const first = new Promise<{ state: 'uncertain' }>((resolve) => { finishFirst = resolve; });
    let runs = 0;
    const sendMessage = vi.fn((message: { type: string }) => {
      if (message.type !== 'captcha:slider-auto-run') return Promise.resolve(undefined);
      runs += 1;
      return runs === 1 ? first : Promise.resolve({ state: 'success' });
    });
    let updateSettings!: (settings: unknown) => void;
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] }),
        subscribe: (subscriber) => { updateSettings = subscriber; return () => undefined; },
      },
    });
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] });
    await vi.advanceTimersByTimeAsync(500);
    expect(runs).toBe(1);
    left = 70;
    activator.classList.add('refreshed');
    finishFirst({ state: 'uncertain' });
    await first;
    for (let flush = 0; flush < 5; flush += 1) await Promise.resolve();
    for (let attempt = 0; attempt < 4 && runs === 1; attempt += 1) await vi.advanceTimersByTimeAsync(250);
    expect(runs).toBe(2);
  });
  it('can restart after disable and re-enable without an older run clearing the new one', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    vi.spyOn(document, 'hasFocus').mockImplementation(() => true);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.body.innerHTML = '<div data-slider-captcha><div data-slider-image></div><div data-slider-track></div><button data-slider-handle></button></div>';
    const root = document.querySelector<HTMLElement>('[data-slider-captcha]')!;
    const image = document.querySelector<HTMLElement>('[data-slider-image]')!;
    const track = document.querySelector<HTMLElement>('[data-slider-track]')!;
    const handle = document.querySelector<HTMLElement>('[data-slider-handle]')!;
    root.getBoundingClientRect = () => ({ x: 40, y: 20, left: 40, top: 20, right: 300, bottom: 176, width: 260, height: 156, toJSON: () => ({}) });
    image.getBoundingClientRect = () => ({ x: 40, y: 20, left: 40, top: 20, right: 300, bottom: 120, width: 260, height: 100, toJSON: () => ({}) });
    track.getBoundingClientRect = () => ({ x: 40, y: 130, left: 40, top: 130, right: 300, bottom: 170, width: 260, height: 40, toJSON: () => ({}) });
    handle.getBoundingClientRect = () => ({ x: 40, y: 124, left: 40, top: 124, right: 92, bottom: 176, width: 52, height: 52, toJSON: () => ({}) });
    let finishFirst!: (result: { state: 'success' }) => void;
    let finishSecond!: (result: { state: 'success' }) => void;
    const first = new Promise<{ state: 'success' }>((resolve) => { finishFirst = resolve; });
    const second = new Promise<{ state: 'success' }>((resolve) => { finishSecond = resolve; });
    let runs = 0;
    const sendMessage = vi.fn((message: { type: string }) => {
      if (message.type !== 'captcha:slider-auto-run') return Promise.resolve(undefined);
      runs += 1;
      return runs === 1 ? first : second;
    });
    let updateSettings!: (settings: unknown) => void;
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] }),
        subscribe: (subscriber) => { updateSettings = subscriber; return () => undefined; },
      },
    });
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] });
    await vi.advanceTimersByTimeAsync(500);
    expect(runs).toBe(1);
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [] });
    updateSettings({ ...DEFAULT_SETTINGS, sliderEnabledHosts: [location.hostname] });
    await vi.advanceTimersByTimeAsync(500);
    expect(runs).toBe(2);
    finishFirst({ state: 'success' });
    await first;
    for (let flush = 0; flush < 4; flush += 1) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(300);
    expect(statusText()).toContain('正在拖动');
    finishSecond({ state: 'success' });
    await second;
    for (let flush = 0; flush < 4; flush += 1) await Promise.resolve();
    expect(statusHost()).toBeNull();
  });
  it('keeps the initial enable decision after an explicit read runs before it lands', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<form><img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input id="answer" aria-label="captcha"></form>';
    let releaseSiteState!: (value: unknown) => void;
    const sendMessage = vi.fn((message: { type: string }) => {
      if (message.type === 'captcha:get-site-state') return new Promise((resolve) => { releaseSiteState = resolve; });
      if (message.type === 'captcha:recognize') return Promise.resolve([{ mode: 'digits', text: '1', confidence: .9 }]);
      if (message.type === 'captcha:get-model-status') return Promise.resolve({ status: 'ready' });
      return Promise.resolve(undefined);
    });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;

    await content.workflow.run(document.querySelector('#image') as HTMLImageElement, 'explicit');
    releaseSiteState({ enabled: true });
    await vi.waitFor(async () => expect(await handle({ type: 'captcha:get-status' })).toEqual({ enabled: true }));
    content.disable();
  });

  it('still reports a site remembered as "no slider after the click" as a slider page', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<button class="geetest_btn_click" style="display:block;visibility:visible;opacity:1">Click to verify</button>';
    document.querySelector<HTMLElement>('button')!.getBoundingClientRect = () => ({ x: 40, y: 30, left: 40, top: 30, right: 300, bottom: 80, width: 260, height: 50, toJSON: () => ({}) });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage: vi.fn(async () => undefined),
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ ...DEFAULT_SETTINGS, sliderActivationBlockedHosts: [location.hostname] }),
        subscribe: () => () => undefined,
      },
    });
    await Promise.resolve();
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;
    await expect(handle({ type: 'captcha:page-context' })).resolves.toEqual({ kind: 'slider' });
  });

  it('reconciles automatic state when a dynamically registered new document starts', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:get-site-state' ? { enabled: true } : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content'); const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    await Promise.resolve();
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => unknown;
    expect(sendMessage).toHaveBeenCalledWith({ type: 'captcha:get-site-state' });
    await expect(handle({ type: 'captcha:get-status' })).resolves.toEqual({ enabled: true });
    content.disable();
  });
  it('keeps the explicit status when an older automatic request finishes later', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value); document.body.innerHTML = '<form><img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input aria-label="captcha"></form>';
    let release!: (value: unknown) => void; let signal!: () => void; const started = new Promise<void>((resolve) => { signal = resolve; }); let calls = 0;
    const sendMessage = vi.fn((message: { type: string }) => {
      if (message.type === 'captcha:get-model-status') return Promise.resolve({ status: 'ready' });
      if (message.type !== 'captcha:recognize') return Promise.resolve(undefined);
      calls += 1;
      if (calls === 1) return new Promise((resolve) => { release = resolve; signal(); });
      return Promise.resolve([{ mode: 'digits', text: '2', confidence: .96 }]);
    });
    const { createRuntimeContent } = await import('../../entrypoints/content'); const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } }); const image = document.querySelector('#image') as HTMLImageElement;
    content.enable(); const automatic = content.workflow.run(image, 'automatic'); await started; expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:recognize')).toHaveLength(1);
    await content.workflow.run(image, 'explicit'); release([{ mode: 'digits', text: '1', confidence: .96 }]); await automatic;
    expect(statusText()).toContain('已自动填入验证码');
    expect(statusText()).toContain('2');
  });
  it('preserves a pending confirmation when an enabled site is reconciled again', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<form><img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input aria-label="captcha"></form>';
    let release!: (value: unknown) => void;
    let signal!: () => void;
    const started = new Promise<void>((resolve) => { signal = resolve; });
    const sendMessage = vi.fn((message: { type: string }) => message.type === 'captcha:recognize'
      ? new Promise((resolve) => { release = resolve; signal(); })
      : Promise.resolve(message.type === 'captcha:get-model-status' ? { status: 'ready' } : undefined));
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    content.enable();
    const pending = content.workflow.run(document.querySelector<HTMLImageElement>('#image')!, 'automatic');
    await started;
    content.enable();
    release([{ mode: 'letters', text: 'ABC', confidence: .94 }]);
    await pending;
    expect(statusText()).toContain('ABC');
    expect(statusText()).toContain('填入');
    content.disable();
  });
  it('does not restore status when a pending explicit request resolves after disable', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value); document.body.innerHTML = '<img id="image" src="data:image/png;base64,AQ==">'; let release!: (value: unknown) => void; let signal!: () => void; const started = new Promise<void>((resolve) => { signal = resolve; });
    const sendMessage = vi.fn((message: { type: string }) => message.type === 'captcha:recognize' ? new Promise((resolve) => { release = resolve; signal(); }) : Promise.resolve(message.type === 'captcha:get-model-status' ? { status: 'ready' } : undefined)); const { createRuntimeContent } = await import('../../entrypoints/content'); const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } }); const image = document.querySelector('#image') as HTMLImageElement;
    const pending = content.workflow.run(image, 'explicit'); await started; content.disable(); release([{ mode: 'digits', text: '5', confidence: .9 }]); await pending;
    expect(document.querySelector('[data-local-captcha-status]')).toBeNull();
  });
  it('maps guarded background OCR failures back into workflow status', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value); document.body.innerHTML = '<img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input aria-label="captcha">';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize' ? { type: 'captcha:recognition-error', code: 'model_unavailable' } : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content'); const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    await expect(content.workflow.run(document.querySelector('#image') as HTMLImageElement, 'context')).resolves.toMatchObject({ state: 'model_unavailable' });
  });
  it('shows a low-confidence candidate beside the field and fills only after confirmation', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value); document.body.innerHTML = '<form><img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input id="answer" aria-label="captcha"></form>';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize' ? [{ mode: 'letters', text: 'ABC', confidence: .89 }] : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content'); const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const result = await content.workflow.run(document.querySelector('#image') as HTMLImageElement, 'context');
    expect(result).toMatchObject({ state: 'needs_confirmation', fillValue: 'ABC' });
    expect((document.querySelector('#answer') as HTMLInputElement).value).toBe('');
    const button = statusHost()?.shadowRoot?.querySelector('button.action') as HTMLButtonElement;
    expect(button.textContent).toContain('填入'); button.click();
    await vi.waitFor(() => expect((document.querySelector('#answer') as HTMLInputElement).value).toBe('ABC'));
    expect(statusText()).toContain('已填入验证码');
  });

  it('keeps a conflicting automatic answer actionable without writing before a click', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<form><img alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input aria-label="captcha"></form>';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize' ? [
      { mode: 'alphanumeric', text: '2x4', confidence: .99 },
      { mode: 'arithmetic', text: '2x4', confidence: .98 },
    ] : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const input = document.querySelector('input')!;
    const changed = vi.fn();
    input.addEventListener('input', changed);
    content.enable();
    await expect(content.workflow.run(document.querySelector('img')!, 'automatic')).resolves.toMatchObject({
      state: 'needs_confirmation', reason: 'ambiguous_reading', fillValue: '8',
    });
    expect(input.value).toBe('');
    expect(changed).not.toHaveBeenCalled();
    const fill = statusHost()?.shadowRoot?.querySelector<HTMLButtonElement>('button.action');
    expect(fill?.textContent).toContain('填入');
    fill?.click();
    fill?.click();
    await vi.waitFor(() => expect(input.value).toBe('8'));
    expect(changed).toHaveBeenCalledOnce();
    content.disable();
  });

  it('fills a low-confidence result directly when the direct-fill preference is on', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value); document.body.innerHTML = '<form><img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input id="answer" aria-label="captcha"></form>';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize' ? [{ mode: 'letters', text: 'ABC', confidence: .94 }] : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content'); const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener }, settings: { read: async () => ({ directFill: true }), subscribe: () => () => undefined } });
    await vi.waitFor(() => expect(content.directFillEnabled()).toBe(true));
    const result = await content.workflow.run(document.querySelector('#image') as HTMLImageElement, 'context');
    expect(result).toMatchObject({ state: 'filled', fillValue: 'ABC' });
    await vi.waitFor(() => expect((document.querySelector('#answer') as HTMLInputElement).value).toBe('ABC'));
    expect(statusText()).toContain('已自动填入验证码');
  });

  it('offers explicit replacement without overwriting a non-empty field', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<form><img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input id="answer" aria-label="captcha" value="old"></form>';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize' ? [{ mode: 'digits', text: '2468', confidence: .9 }] : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const result = await content.workflow.run(document.querySelector('#image') as HTMLImageElement, 'explicit');
    expect(result).toMatchObject({ state: 'needs_confirmation', fillValue: '2468' });
    expect((document.querySelector('#answer') as HTMLInputElement).value).toBe('old');
    const button = statusHost()?.shadowRoot?.querySelector('button.action') as HTMLButtonElement;
    expect(button.textContent).toBe('替换');
    button.click();
    await vi.waitFor(() => expect((document.querySelector('#answer') as HTMLInputElement).value).toBe('2468'));
    const shadow = statusHost()!.shadowRoot!;
    expect(shadow.querySelector('.result-value')?.textContent).toBe('2468');
    expect(shadow.querySelector('.message:not(.sr-only)')).toBeNull();
    expect(shadow.querySelector('.actions')?.textContent).toBe('撤回');
    shadow.querySelector<HTMLButtonElement>('.action')!.click();
    await vi.waitFor(() => expect(statusHost()).toBeNull());
    expect(document.querySelector<HTMLInputElement>('#answer')!.value).toBe('old');
  });

  it('defers progress without waiting for model status, and clears old actions on refresh', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    vi.useFakeTimers();
    document.body.innerHTML = '<form><img alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input aria-label="captcha" value="old"></form>';
    let finish!: (result: unknown) => void;
    const sendMessage = vi.fn(async (message: { type: string }) => {
      if (message.type === 'captcha:get-model-status') return new Promise(() => {});
      if (message.type === 'captcha:recognize') return new Promise(resolve => { finish = resolve; });
      return undefined;
    });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const image = document.querySelector('img')!;
    const pending = content.workflow.run(image, 'explicit');
    await vi.advanceTimersByTimeAsync(299);
    expect(statusHost()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(statusText()).toContain('正在识别验证码');
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    finish([{ mode: 'digits', text: '2468', confidence: .95 }]);
    await pending;
    const replace = statusHost()!.shadowRoot!.querySelector<HTMLButtonElement>('.action')!;
    image.src = 'data:image/png;base64,Ag==';
    replace.click();
    expect(document.querySelector('input')!.value).toBe('old');
    expect(statusHost()).toBeNull();
    vi.useRealTimers();
  });

  it('retires a pending progress notice when the route changes without a DOM update', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    vi.useFakeTimers();
    document.body.innerHTML = '<form><img alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input aria-label="captcha"></form>';
    let finish!: (result: unknown) => void;
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? new Promise(resolve => { finish = resolve; }) : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const pending = content.workflow.run(document.querySelector('img')!, 'explicit');
    await vi.advanceTimersByTimeAsync(350);
    expect(statusText()).toContain('正在识别验证码');
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    const original = location.href;
    try {
      history.replaceState(null, '', '/another-form');
      finish([{ mode: 'digits', text: '2468', confidence: .99 }]);
      const result = await pending;
      expect(statusHost()).toBeNull();
      expect(document.querySelector('input')!.value).toBe('');
      expect(result.state).toBe('stale');
    } finally {
      history.replaceState(null, '', original);
    }
  });

  it.each(['reload', 'close', 'edit', 'replace'])('guards a pending field choice on %s', async scenario => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<div><img alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input aria-label="Account note" value="old"></div>';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'digits', text: '8642', confidence: .96 }] : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const image = document.querySelector('img')!;
    const target = document.querySelector('input')!;
    expect((await content.workflow.run(image, 'explicit')).state).toBe('no_field');
    const choose = statusHost()!.shadowRoot!.querySelector<HTMLButtonElement>('.action')!;
    expect(choose.textContent).toBe('选择输入框');
    choose.click();
    expect(target.style.outlineOffset).toBe('2px');
    if (scenario === 'reload') image.dispatchEvent(new Event('load'));
    if (scenario === 'close') image.parentElement!.hidden = true;
    if (scenario === 'edit') target.value = 'new';
    if (scenario === 'reload' || scenario === 'close') await vi.waitFor(() => expect(statusHost()).toBeNull());
    target.click();
    await Promise.resolve();
    expect(target.style.outline).toBe('');
    expect(target.style.outlineOffset).toBe('');
    if (scenario === 'replace') {
      expect(target.value).toBe('8642');
      statusHost()!.shadowRoot!.querySelector<HTMLButtonElement>('.action')!.click();
    }
    expect(target.value).toBe(scenario === 'edit' ? 'new' : 'old');
  });

  it.each([
    { initial: '4632', beforeUndo: '', expected: '4632', scenario: 'protects a prefilled value even when it matches the first reading' },
    { initial: '', beforeUndo: '', expected: '4632', scenario: 'restores the previous extension fill on undo' },
    { initial: '', beforeUndo: 'new', expected: 'new', scenario: 'keeps a page edit made before undo' },
  ])('$scenario', async ({ initial, beforeUndo, expected }) => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<form><img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input id="answer" aria-label="captcha"></form>';
    let round = 0;
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'digits', text: round++ === 0 ? '4632' : '2407', confidence: .95 }]
      : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const image = document.querySelector<HTMLImageElement>('#image')!;
    const answer = document.querySelector<HTMLInputElement>('#answer')!;
    answer.value = initial;
    const first = await content.workflow.run(image, 'explicit');
    expect(first.state).toBe(initial ? 'needs_confirmation' : 'filled');
    image.src = 'data:image/png;base64,Ag==';
    const result = await content.workflow.run(image, 'explicit');
    if (initial) {
      expect(result).toMatchObject({ state: 'needs_confirmation', reason: 'field_not_empty' });
      expect(answer.value).toBe(initial);
      return;
    }
    expect(result).toMatchObject({ state: 'filled', fillValue: '2407', previousValue: '4632' });
    expect(answer.value).toBe('2407');
    const undo = statusHost()!.shadowRoot!.querySelector<HTMLButtonElement>('button.action')!;
    expect(undo.textContent).toBe('撤回');
    if (beforeUndo) answer.value = beforeUndo;
    undo.click();
    if (beforeUndo) await vi.waitFor(() => expect(statusHost()?.shadowRoot?.querySelector('.detail:not([hidden])')?.textContent).toBe('输入框状态已变化'));
    else await vi.waitFor(() => expect(statusHost()).toBeNull());
    expect(answer.value).toBe(expected);
  });

  it('recognizes a middle click by default and ignores ordinary or modified left clicks', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><button id="button">click</button>';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize' ? [{ mode: 'digits', text: '9', confidence: .9 }] : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const image = document.querySelector('#image') as HTMLImageElement;
    const ordinary = image.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(ordinary).toBe(true);
    expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'captcha:recognize' }));

    const controlClick = new MouseEvent('mousedown', { bubbles: true, cancelable: true, ctrlKey: true });
    expect(image.dispatchEvent(controlClick)).toBe(true);
    expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'captcha:recognize' }));

    const middleClick = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1 });
    expect(image.dispatchEvent(middleClick)).toBe(false);
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'captcha:recognize' })));

    document.querySelector('#button')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1 }));
    expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:recognize')).toHaveLength(1);
    content.disable();
  });

  it('captures a middle click before a page listener stops it at the window boundary', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<img id="image" alt="验证码" width="120" height="40" src="data:image/png;base64,AQ==">';
    const blockDocument = (event: MouseEvent) => event.stopPropagation();
    window.addEventListener('mousedown', blockDocument, true);
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'digits', text: '9', confidence: .9 }]
      : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const image = document.querySelector('#image') as HTMLImageElement;

    expect(image.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1, composed: true }))).toBe(false);
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'captcha:recognize' })));

    window.removeEventListener('mousedown', blockDocument, true);
    content.disable();
  });

  it('applies a custom shortcut and updates it from storage without reloading', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ==">';
    let settingsListener: ((settings: unknown) => void) | undefined;
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize' ? [{ mode: 'digits', text: '9', confidence: .9 }] : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ recognitionShortcut: 'alt-click' }),
        subscribe: (next) => { settingsListener = next; return vi.fn(); },
      },
    });
    await Promise.resolve();
    const image = document.querySelector('#image') as HTMLImageElement;

    expect(image.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, altKey: true }))).toBe(false);
    await vi.waitFor(() => expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:recognize')).toHaveLength(1));
    settingsListener?.({ recognitionShortcut: 'shift-click' });
    image.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, altKey: true }));
    expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:recognize')).toHaveLength(1);
    image.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, shiftKey: true }));
    await vi.waitFor(() => expect(sendMessage.mock.calls.filter(([message]) => message.type === 'captcha:recognize')).toHaveLength(2));
  });

  it('applies an exact-host recognition mode to every workflow request', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ==">';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'letters', text: 'CODE', confidence: .99 }]
      : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({
      sendMessage,
      onMessage: { addListener: listener },
      settings: {
        read: async () => ({ ...DEFAULT_SETTINGS, siteRecognitionModes: [{ hostname: location.hostname, mode: 'letters' }] }),
        subscribe: () => vi.fn(),
      },
    });
    await Promise.resolve();
    await content.workflow.run(document.querySelector('#image') as HTMLImageElement, 'explicit');
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'captcha:recognize', modes: ['letters'] }));
  });

  it('shows and copies a recognized value when no input field is found', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    document.body.innerHTML = '<img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ==">';
    const sendMessage = vi.fn(async (message: { type: string }) => {
      if (message.type === 'captcha:recognize') return [{ mode: 'digits', text: '2468', confidence: .96 }];
      if (message.type === 'captcha:get-preferences') return { copyOnNoField: true };
      return undefined;
    });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });

    await expect(content.workflow.run(document.querySelector('#image') as HTMLImageElement, 'explicit')).resolves.toMatchObject({ state: 'no_field', fillValue: '2468' });
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('2468'));
    expect(statusText()).toContain('2468');
    expect(statusText()).toContain('已复制');
  });

  it('respects a disabled no-field copy preference while still showing the result', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    document.body.innerHTML = '<img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ==">';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'digits', text: '1357', confidence: .9 }]
      : message.type === 'captcha:get-preferences' ? { copyOnNoField: false } : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });

    await content.workflow.run(document.querySelector('#image') as HTMLImageElement, 'explicit');

    expect(writeText).not.toHaveBeenCalled();
    expect(statusText()).toContain('1357');
    expect(statusText()).toContain('未找到对应输入框');
  });

  it('keeps conflicting no-field results off the clipboard until the user copies', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    document.body.innerHTML = '<img alt="captcha" width="120" height="40" src="data:image/png;base64,AQ==">';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'alphanumeric', text: '2x4', confidence: .99 }, { mode: 'arithmetic', text: '2x4', confidence: .98 }]
      : message.type === 'captcha:get-preferences' ? { copyOnNoField: true } : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    await expect(content.workflow.run(document.querySelector('img')!, 'explicit')).resolves.toMatchObject({
      state: 'no_field', safeToCopy: false,
    });
    expect(writeText).not.toHaveBeenCalled();
    const copy = statusHost()?.shadowRoot?.querySelector<HTMLButtonElement>('button.action');
    expect(copy?.textContent).toContain('复制');
    copy?.click();
    copy?.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('8'));
    expect(writeText).toHaveBeenCalledOnce();
  });

  it.each([true, false])('skips stale clipboard fallback after cancellation (auto copy: %s)', async automatic => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    const pending = Promise.withResolvers<void>();
    const writeText = vi.fn(() => pending.promise);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const fallback = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: fallback });
    document.body.innerHTML = '<img alt="captcha" width="120" height="40" src="data:image/png;base64,AQ==">';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'digits', text: '2468', confidence: .96 }]
      : message.type === 'captcha:get-preferences' ? { copyOnNoField: automatic } : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const image = document.querySelector('img')!;
    const run = content.workflow.run(image, 'explicit');
    if (automatic) {
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce());
      content.workflow.cancel?.(image);
    } else {
      await run;
      const panel = statusHost()!.shadowRoot!;
      panel.querySelector<HTMLButtonElement>('button.action')!.click();
      expect(writeText).toHaveBeenCalledOnce();
      panel.querySelector<HTMLButtonElement>('button.close')!.click();
    }
    pending.reject(new Error('denied'));
    await run;
    await Promise.resolve();
    expect(fallback).not.toHaveBeenCalled();
    expect(statusHost()).toBeNull();
  });

  it('does not write a low-confidence no-field reading into the clipboard', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    document.body.innerHTML = '<img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ==">';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'digits', text: '1357', confidence: .5 }]
      : message.type === 'captcha:get-preferences' ? { copyOnNoField: true } : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });

    await expect(content.workflow.run(document.querySelector('#image') as HTMLImageElement, 'explicit')).resolves.toMatchObject({ state: 'no_field', fillValue: '1357' });
    await Promise.resolve();
    expect(writeText).not.toHaveBeenCalled();
    expect(statusText()).toContain('1357');
  });

  it('keeps the recognized value visible when clipboard writing fails', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => { throw new Error('denied'); }) } });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => false) });
    document.body.innerHTML = '<img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ==">';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'digits', text: '8642', confidence: .96 }]
      : message.type === 'captcha:get-preferences' ? { copyOnNoField: true } : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });

    await content.workflow.run(document.querySelector('#image') as HTMLImageElement, 'explicit');

    expect(statusText()).toContain('8642');
    expect(statusHost()?.shadowRoot?.querySelector('.detail:not([hidden])')?.textContent).toBe('复制失败');
  });

  it('lets the user select an otherwise unmatched safe field after recognition', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input id="target" aria-label="Account note">';
    const sendMessage = vi.fn(async (message: { type: string }) => message.type === 'captcha:recognize'
      ? [{ mode: 'digits', text: '8642', confidence: .96 }]
      : message.type === 'captcha:get-preferences' ? { copyOnNoField: false } : undefined);
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const image = document.querySelector('#image') as HTMLImageElement;
    const target = document.querySelector('#target') as HTMLInputElement;

    await expect(content.workflow.run(image, 'explicit')).resolves.toMatchObject({ state: 'no_field', fillValue: '8642' });
    const choose = [...statusHost()!.shadowRoot!.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === '选择输入框');
    expect(choose).toBeDefined();
    choose?.click();
    target.click();
    await vi.waitFor(() => expect(target.value).toBe('8642'));
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'captcha:record-activity',
      outcome: 'filled',
      diagnostic: expect.objectContaining({
        trigger: 'explicit',
        source: '内嵌图片',
        score: 65,
        attrMatch: 'captcha',
        scoreReasons: 'captcha or verification attribute | compact captcha-like dimensions | near short input',
        recognizedText: '8642',
      }),
    }));
  });

  it('does not copy an older no-field result after a newer request supersedes it', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    document.body.innerHTML = '<img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ==">';
    let releasePreference!: (value: unknown) => void;
    let preferenceStarted!: () => void;
    const preferencePending = new Promise<void>((resolve) => { preferenceStarted = resolve; });
    let recognitionCalls = 0;
    const sendMessage = vi.fn((message: { type: string }) => {
      if (message.type === 'captcha:recognize') return Promise.resolve([{ mode: 'digits', text: recognitionCalls++ === 0 ? '1111' : '2222', confidence: .96 }]);
      if (message.type === 'captcha:get-preferences') return new Promise((resolve) => { releasePreference = resolve; preferenceStarted(); });
      return Promise.resolve(undefined);
    });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const image = document.querySelector('#image') as HTMLImageElement;

    const older = content.workflow.run(image, 'explicit');
    await preferencePending;
    const input = document.createElement('input');
    input.setAttribute('aria-label', '验证码');
    document.body.append(input);
    await expect(content.workflow.run(image, 'explicit')).resolves.toMatchObject({ state: 'filled', fillValue: '2222' });
    releasePreference({ copyOnNoField: true });
    await older;

    expect(writeText).not.toHaveBeenCalled();
  });

  it('keeps the page silent during automatic recognition when no field is filled and dismisses the toast when the user edits the field', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<form><img id="image" alt="captcha" width="120" height="40" src="data:image/png;base64,AQ=="><input id="answer" aria-label="captcha"></form>';
    let resultMode: 'fail' | 'fill' = 'fail';
    const sendMessage = vi.fn(async (message: { type: string }) => {
      if (message.type === 'captcha:recognize') {
        if (resultMode === 'fail') throw new Error('recognition_failed');
        return [{ mode: 'digits', text: '2468', confidence: .95 }];
      }
      return undefined;
    });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    const content = createRuntimeContent({ sendMessage, onMessage: { addListener: listener } });
    const image = document.querySelector('#image') as HTMLImageElement;
    const answer = document.querySelector('#answer') as HTMLInputElement;

    content.enable();
    await expect(content.workflow.run(image, 'automatic')).resolves.toMatchObject({ state: 'recognition_failed' });
    expect(statusHost()).toBeNull();

    resultMode = 'fill';
    image.src = 'data:image/png;base64,Ag==';
    await expect(content.workflow.run(image, 'automatic')).resolves.toMatchObject({ state: 'filled', fillValue: '2468' });
    expect(answer.value).toBe('2468');
    expect(statusHost()?.shadowRoot?.querySelector('button.action')).toBeNull();

    answer.value = '';
    const userEdit = new Event('input', { bubbles: true });
    Object.defineProperty(userEdit, 'isTrusted', { configurable: true, value: true });
    answer.dispatchEvent(userEdit);
    expect(statusHost()).toBeNull();
    await expect(content.workflow.run(image, 'automatic')).resolves.toMatchObject({ state: 'stale' });
  });

  it('reports a collapsed verification widget as a slider even when it shows a logo image', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<div class="geetest_captcha"><div class="geetest_holder"><div class="geetest_btn_click">Click to verify<img id="logo" alt="GeeTest captcha" width="120" height="40"></div></div></div>';
    const button = document.querySelector<HTMLElement>('.geetest_btn_click')!;
    button.getBoundingClientRect = () => ({ x: 40, y: 30, left: 40, top: 30, right: 300, bottom: 80, width: 260, height: 50, toJSON: () => ({}) });
    document.querySelector('#logo')!.getBoundingClientRect = () => ({ x: 60, y: 40, left: 60, top: 40, right: 180, bottom: 80, width: 120, height: 40, toJSON: () => ({}) });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({ sendMessage: vi.fn(), onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;

    await expect(handle({ type: 'captcha:page-context' })).resolves.toEqual({ kind: 'slider' });

    // A plain text CAPTCHA elsewhere on the page must not take the page over from the widget.
    document.body.insertAdjacentHTML('beforeend', '<form><img id="code" alt="captcha" width="120" height="40"><input aria-label="captcha"></form>');
    document.querySelector('#code')!.getBoundingClientRect = () => ({ x: 40, y: 400, left: 40, top: 400, right: 160, bottom: 440, width: 120, height: 40, toJSON: () => ({}) });
    await expect(handle({ type: 'captcha:page-context' })).resolves.toEqual({ kind: 'slider' });
  });

  it('prioritizes visible text CAPTCHAs and ignores disallowed generic activators in page-context', async () => {
    vi.stubGlobal('defineContentScript', (value: unknown) => value);
    document.body.innerHTML = '<form><button type="button" id="send">发送验证码</button></form>';
    const button = document.querySelector('#send')!;
    button.getBoundingClientRect = () => ({ x: 40, y: 30, left: 40, top: 30, right: 200, bottom: 70, width: 160, height: 40, toJSON: () => ({}) });
    const { createRuntimeContent } = await import('../../entrypoints/content');
    createRuntimeContent({ sendMessage: vi.fn(), onMessage: { addListener: listener } });
    const handle = listener.mock.calls[0]?.[0] as (message: unknown) => Promise<unknown>;

    await expect(handle({ type: 'captcha:page-context' })).resolves.toEqual({ kind: 'none' });

    document.querySelector('form')!.insertAdjacentHTML('beforeend', '<img id="cap" alt="captcha" width="120" height="40"><input placeholder="验证码">');
    await expect(handle({ type: 'captcha:page-context' })).resolves.toEqual({ kind: 'text' });
  });
});
