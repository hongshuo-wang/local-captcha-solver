import { afterEach, expect, it, vi } from 'vitest';
import { bindingScope } from '../../src/platform/binding-store';
import type { RuntimeMessageListener } from '../../src/platform/runtime-messaging';

const scope = bindingScope(location.href);
const saved = { scope, kind: 'text', image: '#picture', field: '#value' };
const begin = { type: 'captcha:begin-binding', kind: 'text', scope, attemptId: 'test-1' };
const picker = '[data-local-captcha-binding]';

function cleanup() {
  if ('__localCaptchaShortcutCleanup' in document && typeof document.__localCaptchaShortcutCleanup === 'function') {
    document.__localCaptchaShortcutCleanup();
    Reflect.deleteProperty(document, '__localCaptchaShortcutCleanup');
  }
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function setup(read: () => Promise<unknown> = async () => []) {
  vi.stubGlobal('defineContentScript', (value: unknown) => value);
  const { createRuntimeContent } = await import('../../entrypoints/content');
  const addListener = vi.fn<(listener: RuntimeMessageListener) => void>();
  const unsubscribe = vi.fn();
  const subscribe = vi.fn((_notify: (value: unknown) => void) => unsubscribe);
  const sendMessage = vi.fn(async (_message: unknown) => undefined);
  createRuntimeContent({ sendMessage, onMessage: { addListener }, bindings: { read, subscribe } });
  const request = async (message: unknown) => addListener.mock.calls[0][0](message, {});
  const status = () => request({ type: 'captcha:binding-status' });
  return { request, status, notify: subscribe.mock.calls[0][0], unsubscribe, sendMessage };
}

it('keeps a newer notification when the initial read arrives late, and reflects removal', async () => {
  const initial = Promise.withResolvers<unknown>();
  const { status, notify } = await setup(() => initial.promise);
  await expect(status()).resolves.toEqual({ text: 'none', slider: 'none' });
  notify([saved]);
  initial.resolve([]);
  await initial.promise;
  await expect(status()).resolves.toEqual({ text: 'waiting', slider: 'none' });
  notify(undefined);
  await expect(status()).resolves.toEqual({ text: 'none', slider: 'none' });
});

it('reports only bindings for the current path on each status request', async () => {
  const { status, notify } = await setup();
  const other = `${scope}other`;
  notify([saved, { scope: other, kind: 'slider', image: '#picture', handle: '#handle', track: '#track' }]);
  await expect(status()).resolves.toEqual({ text: 'waiting', slider: 'none' });
  const original = location.href;
  try {
    history.replaceState(null, '', other);
    await expect(status()).resolves.toEqual({ text: 'none', slider: 'waiting' });
  } finally {
    history.replaceState(null, '', original);
  }
});

it('blocks selection after a failed read until the first storage notification', async () => {
  const { request, notify } = await setup(async () => { throw new Error('read failed'); });
  await expect(request(begin)).resolves.toEqual({ started: false, reason: 'bindings-not-ready' });
  expect(document.querySelector(picker)).toBeNull();
  notify([]);
  await expect(request(begin)).resolves.toEqual({ started: true });
});

it('retries a failed storage read on start without requiring a storage change', async () => {
  const read = vi.fn(async () => [saved]).mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
  const { request, status } = await setup(read);
  await expect(request(begin)).resolves.toEqual({ started: false, reason: 'bindings-not-ready' });
  await expect(request(begin)).resolves.toEqual({ started: true });
  await expect(status()).resolves.toEqual({ text: 'waiting', slider: 'none' });
  expect(read).toHaveBeenCalledTimes(3);
});

it('leaves the current picker intact for requests with the wrong scope or kind', async () => {
  const { request } = await setup();
  await request(begin);
  const current = document.querySelector(picker);
  expect(current).not.toBeNull();
  for (const invalid of [{ scope: `${scope}other` }, { kind: 'unknown' }]) {
    await expect(request({ ...begin, ...invalid })).resolves.toEqual({ started: false, reason: 'invalid-binding' });
    expect(document.querySelector(picker)).toBe(current);
  }
});

it('stops before cancelling the slider if disposed during the initial read', async () => {
  const initial = Promise.withResolvers<unknown>();
  const { request, sendMessage } = await setup(() => initial.promise);
  const pending = request(begin);
  cleanup();
  initial.resolve([]);
  await expect(pending).resolves.toMatchObject({ started: false });
  expect(sendMessage).not.toHaveBeenCalledWith({ type: 'captcha:cancel-slider' });
  expect(document.querySelector(picker)).toBeNull();
});

async function pauseStart() {
  const { request, sendMessage } = await setup();
  const cancel = Promise.withResolvers<undefined>();
  sendMessage.mockImplementationOnce(() => cancel.promise);
  const pending = request(begin);
  await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith({ type: 'captcha:cancel-slider' }));
  return { request, pending, resume: () => cancel.resolve(undefined) };
}

it('keeps the newer image selection when an earlier picker start resumes late', async () => {
  const { request, pending, resume } = await pauseStart();
  await expect(request({ ...begin, attemptId: 'test-2' })).resolves.toEqual({ started: true });
  const current = document.querySelector(picker);
  const progress = () => document.querySelector(picker)?.shadowRoot?.querySelector('[data-progress]')?.textContent;
  const image = document.body.appendChild(new Image(100, 40));
  try {
    image.click();
    expect(progress()).toBe('2/2');
    resume();
    await expect(pending).resolves.toEqual({ started: false, reason: 'interrupted' });
    expect(document.querySelector(picker)).toBe(current);
    expect(progress()).toBe('2/2');
  } finally {
    image.remove();
  }
});

it('retires a pending start even when the page immediately returns to the same URL', async () => {
  const navigation = new EventTarget();
  vi.stubGlobal('navigation', navigation);
  const { request, pending, resume } = await pauseStart();
  const original = location.href;
  try {
    history.replaceState(null, '', `${scope}other`);
    navigation.dispatchEvent(Object.assign(new Event('currententrychange'), { from: { url: original } }));
  } finally {
    history.replaceState(null, '', original);
    resume();
  }
  await expect(pending).resolves.toMatchObject({ started: false });
  expect(document.querySelector(picker)).toBeNull();
  await expect(request(begin)).resolves.toEqual({ started: true });
});

it.each(['navigation', 'disposal'])('does not open a delayed picker after %s', async action => {
  const { pending, resume } = await pauseStart();
  const original = location.href;
  try {
    if (action === 'navigation') history.replaceState(null, '', `${scope}other`);
    else cleanup();
    resume();
    await expect(pending).resolves.toEqual({ started: false, reason: action === 'navigation' ? 'page-changed' : 'interrupted' });
    expect(document.querySelector(picker)).toBeNull();
  } finally {
    history.replaceState(null, '', original);
  }
});

it('interrupts the previous picker, resumes observation on cancel and releases the subscription', async () => {
  const { request, sendMessage, unsubscribe } = await setup();
  const enabled = () => request({ type: 'captcha:get-status' });
  await request({ type: 'captcha:auto-enable' });
  await expect(enabled()).resolves.toEqual({ enabled: true });
  await request(begin);
  await request({ ...begin, attemptId: 'test-2' });
  expect(document.querySelectorAll(picker)).toHaveLength(1);
  await expect(enabled()).resolves.toEqual({ enabled: false });
  expect(sendMessage).toHaveBeenCalledWith({ type: 'captcha:record-binding', diagnostic: expect.objectContaining({
    attemptId: 'test-1', event: 'cancelled', reason: 'interrupted',
  }) });
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  await expect(enabled()).resolves.toEqual({ enabled: true });
  expect(document.querySelector(picker)).toBeNull();
  await request({ type: 'captcha:auto-disable' });
  await request({ ...begin, attemptId: 'test-3' });
  cleanup();
  expect(document.querySelector(picker)).toBeNull();
  expect(unsubscribe).toHaveBeenCalledOnce();
});
