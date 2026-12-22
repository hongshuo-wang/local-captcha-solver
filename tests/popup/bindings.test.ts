import { afterEach, describe, expect, it, vi } from 'vitest';

import { bindingControls, startPopupBindings } from '../../src/popup/bindings';
import type { PopupControllerAdapter } from '../../src/popup/controller';

const page = { id: 5, url: 'https://example.test/login', windowId: 1 };
const frameUrl = 'https://vendor.test/widget';

function isRequest(message: unknown): message is { type: string; scope?: unknown; kind?: unknown } {
  return typeof message === 'object' && message !== null && 'type' in message && typeof message.type === 'string';
}

interface Harness {
  close: ReturnType<typeof vi.fn>;
  adapter: PopupControllerAdapter;
  root: HTMLElement;
  sent: { type?: unknown; scope?: unknown; kind?: unknown; frameId?: number }[];
  requests: string[][];
  grantFrame: boolean;
}

function harness(savedScope?: string, bindingState = 'ready', locale: 'zh_CN' | 'en' = 'zh_CN'): Harness {
  const root = document.createElement('main');
  root.append(document.createRange().createContextualFragment(bindingControls(locale, true)));
  document.body.append(root);
  const sent: Harness['sent'] = [];
  const requests: string[][] = [];
  const state = { grantFrame: true };
  const messagesFor = (scope: string) => savedScope === scope ? [{ kind: 'text' }] : [];
  const adapter: PopupControllerAdapter = {
    tabs: {
      query: async () => [page],
      sendMessage: async (_tabId, message, options) => {
        if (!isRequest(message)) return;
        sent.push({ frameId: options?.frameId, ...message });
        if (message.type === 'captcha:page-context') return { kind: options?.frameId === 3 ? 'text' : 'none' };
        if (message.type === 'captcha:ping') return { ok: true };
        if (message.type === 'captcha:binding-status') {
          if (bindingState === 'offline') throw new Error('offline');
          return { text: bindingState };
        }
        if (message.type === 'captcha:begin-binding') return { started: true };
        return undefined;
      },
    },
    scripting: {
      executeScript: async () => [],
      frameOrigins: async () => ['https://vendor.test'],
      frameTargets: async () => state.grantFrame
        ? [{ frameId: 0, url: page.url }, { frameId: 3, url: frameUrl }]
        : [{ frameId: 0, url: page.url }],
    },
    runtime: {
      sendMessage: async (request) => {
        if (!isRequest(request)) return;
        sent.push(request);
        if (request.type === 'captcha:get-bindings') return { ok: true, scope: request.scope, bindings: messagesFor(String(request.scope)) };
        if (request.type === 'captcha:remove-binding') return { ok: true };
        return undefined;
      },
    },
    permissions: {
      contains: async () => true,
      request: async (details) => { requests.push([...details.origins]); state.grantFrame = true; return true; },
    },
  };
  const close = vi.fn();
  startPopupBindings(root, adapter, locale, close, true);
  return { adapter, root, sent, requests, close, get grantFrame() { return state.grantFrame; }, set grantFrame(value: boolean) { state.grantFrame = value; } };
}

afterEach(() => { document.body.textContent = ''; });

async function settled(app: Harness) {
  await vi.waitFor(() => { expect(app.root.querySelector<HTMLButtonElement>('[data-bind="text"]')?.disabled).toBe(false); });
}

describe('popup binding targets', () => {
  it('explains why binding is unavailable without an active tab', async () => {
    const { adapter } = harness();
    const root = document.createElement('main');
    root.innerHTML = bindingControls('en', false);
    startPopupBindings(root, { ...adapter, tabs: { ...adapter.tabs, query: async () => [] } }, 'en', vi.fn(), false);
    await vi.waitFor(() => expect(root.querySelector('[data-binding-status="text"]')?.textContent).toContain('Open a regular website'));
    expect(root.querySelector<HTMLButtonElement>('[data-bind="text"]')!.disabled).toBe(true);
  });

  it('clears management controls on an unsupported frame', async () => {
    const app = harness(frameUrl);
    app.adapter.scripting!.frameTargets = async () => [
      { frameId: 0, url: page.url }, { frameId: 3, url: frameUrl }, { frameId: 4, url: 'about:blank' },
    ];
    await settled(app);
    const picker = app.root.querySelector<HTMLSelectElement>('[data-binding-frame]')!;
    const remove = app.root.querySelector<HTMLButtonElement>('[data-remove-binding="text"]')!;
    expect(remove.hidden).toBe(false);
    picker.value = '2';
    picker.dispatchEvent(new Event('change'));
    expect(remove.hidden).toBe(true);
    expect(app.root.querySelector('[data-binding-status="text"]')?.textContent).toContain('普通网页');
  });

  it('offers every reachable document and starts the picker in the one showing the CAPTCHA', async () => {
    const app = harness();
    await settled(app);
    const picker = app.root.querySelector<HTMLSelectElement>('[data-binding-frame]')!;
    expect(app.root.querySelector<HTMLElement>('[data-frame-picker]')!.hidden).toBe(false);
    expect([...picker.options].map((option) => option.textContent)).toEqual(['本页', 'vendor.test/widget']);
    expect(picker.value).toBe('1');
    app.root.querySelector<HTMLButtonElement>('[data-bind="text"]')!.click();
    await vi.waitFor(() => { expect(app.sent.some((entry) => entry.type === 'captcha:begin-binding')).toBe(true); });
    expect(app.sent.find((entry) => entry.type === 'captcha:begin-binding')).toMatchObject({ kind: 'text', scope: frameUrl, frameId: 3 });
    expect(app.sent.find((entry) => entry.type === 'captcha:get-bindings')).toMatchObject({ scope: frameUrl });
  });

  it('asks for one frame origin before it can be bound and reuses the selection', async () => {
    const app = harness();
    app.grantFrame = false;
    await settled(app);
    const picker = app.root.querySelector<HTMLSelectElement>('[data-binding-frame]')!;
    expect([...picker.options].map((option) => option.textContent)).toEqual(['本页', 'vendor.test · 需要授权']);
    picker.value = '1';
    picker.dispatchEvent(new Event('change'));
    app.root.querySelector<HTMLButtonElement>('[data-bind="text"]')!.click();
    await vi.waitFor(() => { expect(app.requests).toEqual([['http://vendor.test/*', 'https://vendor.test/*']]); });
    await vi.waitFor(() => { expect(app.sent.some((entry) => entry.type === 'captcha:begin-binding')).toBe(true); });
    expect(app.sent.find((entry) => entry.type === 'captcha:begin-binding')).toMatchObject({ scope: frameUrl, frameId: 3 });
  });

  it('keeps permission errors visible and closes once after a successful retry', async () => {
    const app = harness();
    app.grantFrame = false;
    await settled(app);
    const picker = app.root.querySelector<HTMLSelectElement>('[data-binding-frame]')!;
    picker.value = '1';
    picker.dispatchEvent(new Event('change'));
    await settled(app);
    const request = app.adapter.permissions.request;
    app.adapter.permissions.request = async () => false;
    app.root.querySelector<HTMLButtonElement>('[data-bind="text"]')!.click();
    await vi.waitFor(() => expect(app.sent).toContainEqual(expect.objectContaining({ type: 'captcha:record-binding', diagnostic: expect.objectContaining({ kind: 'text', step: 'intro', event: 'failed', reason: 'site-access-not-granted', attemptId: expect.stringMatching(/^[a-z0-9]+-[a-z0-9]+$/) }) })));
    expect(app.sent.some((entry) => entry.type === 'captcha:begin-binding')).toBe(false);
    expect(app.close).not.toHaveBeenCalled();
    expect(app.root.querySelector('[data-binding-status="text"]')?.textContent).toContain('未授权');
    expect(app.root.querySelector('[data-bind="text"]')?.textContent).toBe('重试');
    app.adapter.permissions.request = request;
    app.root.querySelector<HTMLButtonElement>('[data-bind="text"]')!.click();
    await vi.waitFor(() => expect(app.close).toHaveBeenCalledTimes(1));
  });

  it('keeps controls locked during startup and recovers even when logging is unavailable', async () => {
    const app = harness(frameUrl, 'ready', 'en');
    await settled(app);
    const begin = Promise.withResolvers<unknown>();
    const send = app.adapter.tabs.sendMessage!;
    app.adapter.tabs.sendMessage = vi.fn<typeof send>(async (id, msg, options) => {
      if (isRequest(msg) && msg.type === 'captcha:begin-binding') return begin.promise;
      return send(id, msg, options);
    });
    const runtime = app.adapter.runtime.sendMessage;
    app.adapter.runtime.sendMessage = async msg => {
      if (isRequest(msg) && msg.type === 'captcha:record-binding') throw new Error('offline');
      return runtime(msg);
    };
    const button = app.root.querySelector<HTMLButtonElement>('[data-bind="slider"]')!;
    button.click();
    await vi.waitFor(() => expect(app.adapter.tabs.sendMessage).toHaveBeenCalledWith(5, expect.objectContaining({ type: 'captcha:begin-binding' }), { frameId: 3 }));
    expect(button.disabled).toBe(true);
    expect(app.root.querySelector<HTMLButtonElement>('[data-remove-binding="text"]')!.disabled).toBe(true);
    expect(app.root.querySelector<HTMLButtonElement>('[data-bind="text"]')!.disabled).toBe(true);
    button.click();
    expect(app.root.querySelector<HTMLSelectElement>('[data-binding-frame]')!.disabled).toBe(true);
    begin.resolve({ started: false, reason: 'operation-in-progress' });
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(vi.mocked(app.adapter.tabs.sendMessage!).mock.calls.filter(([, msg]) => isRequest(msg) && msg.type === 'captcha:begin-binding')).toHaveLength(1);
    expect(app.close).not.toHaveBeenCalled();
    expect(app.root.querySelector('[data-binding-status="slider"]')?.textContent).toBe('Busy. Try again shortly.');
    expect(button.textContent).toBe('Retry');
  });

  it('reports a page change without starting on the new page', async () => {
    const app = harness();
    await settled(app);
    app.adapter.tabs.query = async () => [{ ...page, url: 'https://example.test/other' }];
    app.root.querySelector<HTMLButtonElement>('[data-bind="text"]')!.click();
    await settled(app);
    expect(app.root.querySelector('[data-binding-status="text"]')?.textContent).toContain('页面已变化');
    expect(app.close).not.toHaveBeenCalled();
    expect(app.sent.some(entry => entry.type === 'captcha:begin-binding')).toBe(false);
  });

  it('disables editing when the stored configuration cannot be verified', async () => {
    const app = harness();
    app.adapter.runtime.sendMessage = async () => ({ ok: true, scope: frameUrl, bindings: [null] });
    await vi.waitFor(() => expect(app.root.querySelector('[data-binding-summary]')?.textContent).toContain('无法读取绑定'));
    expect(app.root.querySelector<HTMLButtonElement>('[data-bind="text"]')!.disabled).toBe(true);
    expect(app.root.querySelector<HTMLButtonElement>('[data-remove-binding="text"]')!.hidden).toBe(true);
  });

  it('hides removal during a switch and discards an old frame response', async () => {
    const app = harness(frameUrl);
    await settled(app);
    const picker = app.root.querySelector<HTMLSelectElement>('[data-binding-frame]')!;
    const remove = app.root.querySelector<HTMLButtonElement>('[data-remove-binding="text"]')!;
    const slow = Promise.withResolvers<unknown>();
    const runtime = app.adapter.runtime.sendMessage;
    app.adapter.runtime.sendMessage = vi.fn<typeof runtime>().mockReturnValueOnce(slow.promise).mockImplementation(runtime);
    picker.value = '0';
    picker.dispatchEvent(new Event('change'));
    expect(app.adapter.runtime.sendMessage).toHaveBeenCalledWith({ type: 'captcha:get-bindings', scope: page.url });
    expect(remove.hidden).toBe(true);
    picker.value = '1';
    picker.dispatchEvent(new Event('change'));
    await settled(app);
    expect(remove.hidden).toBe(false);
    expect(app.root.querySelector('[data-binding-summary]')?.textContent).toBe('本页已保存绑定');
    picker.value = '0';
    picker.dispatchEvent(new Event('change'));
    await settled(app);
    slow.resolve({ ok: true, scope: page.url, bindings: [{ kind: 'text' }] });
    await slow.promise;
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(remove.hidden).toBe(true);
    expect(app.root.querySelector('[data-binding-summary]')?.textContent).toBe('手动绑定');
  });

  it.each([
    ['ambiguous', '匹配到多个目标，请重新绑定。'],
    ['unsupported', '目标已变化，请重新绑定。'],
    ['waiting', '等待验证码出现。'],
    ['none', '暂时无法检查绑定。'],
    ['offline', '暂时无法检查绑定。'],
    ['invalid', '暂时无法检查绑定。'],
  ] as const)('shows the saved binding state: %s', async (bindingState, message) => {
    const app = harness(frameUrl, bindingState);
    await settled(app);
    expect(app.root.querySelector<HTMLElement>('[data-binding-status="text"]')!.textContent).toBe(message);
    expect(app.root.querySelector('[data-binding-summary]')?.textContent).toBe('本页已保存绑定');
  });

  it('reports the saved binding of the selected document and removes it by that scope', async () => {
    const app = harness(frameUrl);
    await settled(app);
    const remove = app.root.querySelector<HTMLButtonElement>('[data-remove-binding="text"]')!;
    expect(app.root.querySelector<HTMLElement>('[data-binding-status="text"]')!.textContent).toBe('当前绑定可用。');
    expect(remove.hidden).toBe(false);
    remove.click();
    await vi.waitFor(() => { expect(app.sent.some((entry) => entry.type === 'captcha:remove-binding')).toBe(true); });
    expect(app.sent.find((entry) => entry.type === 'captcha:remove-binding')).toMatchObject({ kind: 'text', scope: frameUrl });
  });
});
