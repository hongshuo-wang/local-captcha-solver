import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindingScope, type CaptchaBinding } from '../../src/platform/binding-store';
import { bindingTargetState, pageBinding, resolveSliderBinding, resolveTextBinding, selectorForBinding, textBindingImageTarget } from '../../src/content/binding-targets';
import { createCaptchaWorkflow } from '../../src/content/workflow';
import { observeCaptchaImages } from '../../src/content/observer';
import { discoverSliderChallenge } from '../../src/slider/challenge-discovery';
import { startBindingPicker } from '../../src/content/binding-picker';
import type { BindingDiagnostic } from '../../src/platform/binding-diagnostics';

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); vi.restoreAllMocks(); });

const binding: Extract<CaptchaBinding, { kind: 'text' }> = { kind: 'text', scope: 'https://example.test/login', image: 'img.picture', field: 'input[name=answer]' };
const markup = '<div id="dialog"><img class="picture" width="120" height="40" src="data:image/png;base64,AQ=="><input name="answer"><input aria-label="captcha" id="distractor"></div>';
const acquire = async () => ({ state: 'ready' as const, dataUrl: 'data:image/png;base64,AQ==', mimeType: 'image/png', revision: 'r1' });

describe('saved CAPTCHA targets', () => {
  it('keeps a binding after Element Plus regenerates field IDs and reuses an old ID elsewhere', () => {
    const render = (prefix: number, index: number) => {
      document.body.innerHTML = `<form>
        <input id="el-id-${prefix}-1" class="el-input__inner" placeholder="Account">
        <input id="el-id-${prefix}-${index}" class="el-input__inner" placeholder="Verification code">
        <img class="el-image__inner">
      </form>`;
      return document.querySelector<HTMLInputElement>('input[placeholder="Verification code"]')!;
    };
    const first = render(314, 3);
    const saved = { ...binding, image: selectorForBinding(document.querySelector('img')!)!, field: selectorForBinding(first)! };
    const recreated = render(8257, 5);
    expect(resolveTextBinding(saved)?.field).toBe(recreated);
    document.querySelector('input')!.id = first.id;
    expect(resolveTextBinding(saved)?.field).toBe(recreated);
    recreated.after(recreated.cloneNode());
    expect(resolveTextBinding(saved)).toBeUndefined();
  });

  it('ignores generated ancestor IDs and keeps explicit IDs as the preferred selector', () => {
    document.body.innerHTML = `<div class="answer" id="el-id-42-1"><input></div>
      <div><input id="el-id-answer-2" name="answer"></div>`;
    const container = document.querySelector('.answer')!;
    const field = container.querySelector('input')!;
    const saved = selectorForBinding(field)!;
    container.id = 'el-id-73-9';
    expect(document.querySelector(saved)).toBe(field);
    expect(selectorForBinding(document.querySelector('[name="answer"]')!)).toBe('input#el-id-answer-2');
  });

  it('locates a recreated popup with a refreshed image and rejects duplicate visible targets', () => {
    document.body.innerHTML = markup;
    const original = resolveTextBinding(binding)!;
    const selector = selectorForBinding(original.image)!;
    expect(selector).not.toContain('src');
    document.body.innerHTML = markup;
    const recreated = resolveTextBinding({ ...binding, image: selector })!;
    expect(recreated.image).not.toBe(original.image);
    recreated.image.src = 'data:image/png;base64,Ag==';
    expect(resolveTextBinding(binding)?.image).toBe(recreated.image);
    recreated.image.after(recreated.image.cloneNode());
    expect(resolveTextBinding(binding)).toBeUndefined();
  });

  it('classifies saved targets that are waiting, ambiguous, or ready', () => {
    document.body.innerHTML = markup;
    expect(bindingTargetState(binding)).toBe('ready');
    document.querySelector('img')!.remove();
    expect(bindingTargetState(binding)).toBe('waiting');
    const image = document.createElement('img');
    image.className = 'picture';
    document.body.prepend(image);
    expect(bindingTargetState(binding)).toBe('ready');
    image.after(image.cloneNode());
    expect(bindingTargetState(binding)).toBe('ambiguous');
    image.remove();
    const field = document.querySelector<HTMLInputElement>('input[name=answer]')!;
    field.disabled = true;
    expect(bindingTargetState(binding)).toBe('waiting');
    field.disabled = false;
    field.readOnly = true;
    expect(bindingTargetState(binding)).toBe('waiting');
    field.readOnly = false;
    expect(bindingTargetState(binding)).toBe('ready');
    field.type = 'checkbox';
    expect(bindingTargetState(binding)).toBe('unsupported');
  });

  it('checks only the supplied subtree when reporting binding readiness', () => {
    document.body.innerHTML = `${markup}<input name="answer">`;
    expect(bindingTargetState(binding)).toBe('ambiguous');
    expect(bindingTargetState(binding, document.querySelector('#dialog')!)).toBe('ready');
  });

  it('accepts a click on a unique image wrapper while keeping fields out of image selection', () => {
    document.body.innerHTML = '<div class="captcha"><span class="art"><img class="picture"></span><input name="answer"></div>';
    const span = document.querySelector('span')!;
    const input = document.querySelector('input')!;
    expect(textBindingImageTarget(span, new MouseEvent('click'))).toBe(document.querySelector('img'));
    expect(textBindingImageTarget(input, new MouseEvent('click'))).toBeUndefined();
  });

  it('remembers the CAPTCHA input among repeated login fields and rejects ambiguous replacements', async () => {
    const loginMarkup = `<form class="login-form">
      <div class="form-item"><div class="form-input"><input class="input-inner" type="text" placeholder="账号"></div></div>
      <div class="form-item"><div class="form-input"><input class="input-inner" type="password" placeholder="密码"></div></div>
      <div class="form-item"><div class="form-input"><input class="input-inner" type="text" placeholder="验证码"></div><img class="login-code-img" width="100" height="40"></div>
    </form>`;
    document.body.innerHTML = loginMarkup;
    const originalField = document.querySelector<HTMLInputElement>('input[placeholder="验证码"]')!;
    originalField.value = 'user-entered-answer';
    const save = vi.fn(async (_binding: CaptchaBinding) => undefined);
    const record = vi.fn();
    const stop = startBindingPicker({
      kind: 'text', locale: 'zh_CN',
      validate: async (value) => value.kind === 'text' && resolveTextBinding(value)?.field === originalField ? 'ok' : 'changed',
      save, record, onFinish: () => undefined,
    });
    try {
      const shadow = document.querySelector('[data-local-captcha-binding]')!.shadowRoot!;
      expect(shadow.querySelector('[data-progress]')!.textContent).toBe('1/2');
      expect(shadow.querySelector('[data-instruction]')!.textContent).toBe('选择验证码图片');
      document.querySelector<HTMLImageElement>('img')!.click();
      expect(shadow.querySelector('[data-progress]')!.textContent).toBe('2/2');
      expect(shadow.querySelector('[data-instruction]')!.textContent).toBe('选择输入框');
      originalField.click();
      expect(shadow.querySelector<HTMLButtonElement>('[data-save]')!.hidden).toBe(false);
      shadow.querySelector<HTMLButtonElement>('[data-save]')!.click();
      await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
      const saved = save.mock.calls[0]![0] as Extract<CaptchaBinding, { kind: 'text' }>;
      expect(JSON.stringify(saved)).not.toContain(originalField.value);
      expect(record.mock.calls.map(([event]) => [event.event, event.step])).toEqual([
        ['started', 'image'], ['selected', 'image'], ['selected', 'field'], ['saved', 'confirm'],
      ]);
      expect(record.mock.calls[2]![0]).toMatchObject({ strategy: 'placeholder', closestMatchCount: 1, tag: 'input', attributes: ['placeholder', 'class'] });
      expect(new Set(record.mock.calls.map(([event]) => event.attemptId)).size).toBe(1);
      for (const value of ['user-entered-answer', '验证码', 'login-code-img']) expect(JSON.stringify(record.mock.calls)).not.toContain(value);

      document.body.innerHTML = loginMarkup;
      const recreatedField = document.querySelector<HTMLInputElement>('input[placeholder="验证码"]')!;
      const row = recreatedField.closest('.form-item')!;
      row.parentElement!.prepend(row);
      expect(resolveTextBinding(saved)?.field).toBe(recreatedField);
      expect(recreatedField).not.toBe(originalField);

      row.after(row.cloneNode(true));
      expect(resolveTextBinding(saved)).toBeUndefined();
      expect(selectorForBinding(recreatedField)).toBeUndefined();
    } finally { stop(); }
  });

  it('moves away from overlapping targets and keeps controls available when going back', () => {
    document.body.innerHTML = markup;
    const save = vi.fn(async () => undefined);
    const stop = startBindingPicker({ kind: 'text', locale: 'en', validate: async () => 'ok', save, onFinish: vi.fn() });
    try {
      const shadow = document.querySelector('[data-local-captcha-binding]')!.shadowRoot!;
      const panel = shadow.querySelector<HTMLElement>('section')!;
      const back = shadow.querySelector<HTMLButtonElement>('[data-back]')!;
      const image = document.querySelector('img')!;
      panel.getBoundingClientRect = () => new DOMRect(50, innerHeight - 60, 260, 38);
      image.getBoundingClientRect = () => new DOMRect(20, innerHeight - 80, 120, 40);
      expect(back.hidden).toBe(true);
      image.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      expect(panel.dataset.corner).toBe('top');
      image.click();
      document.querySelector('input')!.click();
      expect(back.hidden).toBe(false);
      expect(back.getAttribute('aria-label')).toBe('Back');
      expect(shadow.querySelector('[data-save]')!.getAttribute('aria-label')).toBe('Save & recognize');
      const enter = new KeyboardEvent('keydown', { key: 'Enter', composed: true, bubbles: true, cancelable: true });
      back.dispatchEvent(enter);
      expect(enter.defaultPrevented).toBe(false);
      back.click();
      expect(shadow.querySelector('[data-instruction]')!.textContent).toBe('Select input field');
      expect(shadow.querySelector<HTMLButtonElement>('[data-save]')!.hidden).toBe(true);
      expect(save).not.toHaveBeenCalled();
    } finally { stop(); }
  });

  it('lets the panel be dragged out of the way and kept inside the viewport', () => {
    document.body.innerHTML = '<img class="picture"><input name="answer">';
    const stop = startBindingPicker({ kind: 'text', locale: 'zh_CN', validate: async () => 'ok', save: async () => undefined, onFinish: () => undefined });
    try {
      const shadow = document.querySelector('[data-local-captcha-binding]')!.shadowRoot!;
      const panel = shadow.querySelector<HTMLElement>('section')!;
      const header = shadow.querySelector<HTMLElement>('header')!;
      panel.getBoundingClientRect = () => ({ left: 0, top: 0, right: 420, bottom: 200, width: 420, height: 200, x: 0, y: 0, toJSON: () => ({}) });
      expect(panel.style.left).toBe('');

      const pointer = (type: string, clientX: number, clientY: number): PointerEvent => {
        const event = new PointerEvent(type, { bubbles: true });
        Object.defineProperty(event, 'button', { configurable: true, value: 0 });
        Object.defineProperty(event, 'pointerId', { configurable: true, value: 7 });
        Object.defineProperty(event, 'clientX', { configurable: true, value: clientX });
        Object.defineProperty(event, 'clientY', { configurable: true, value: clientY });
        return event;
      };
      header.dispatchEvent(pointer('pointerdown', 100, 50));
      header.dispatchEvent(pointer('pointermove', 3000, 3000));
      expect(panel.style.left).toBe(`${innerWidth - 420}px`);
      expect(panel.style.top).toBe(`${innerHeight - 200}px`);
      header.dispatchEvent(pointer('pointerup', 3000, 3000));
      expect(panel.dataset.dragging).toBeUndefined();

      shadow.querySelector<HTMLButtonElement>('[data-move]')!.click();
      expect(panel.dataset.corner).toBe('top');
      expect(panel.style.left).toBe('');
      expect(panel.style.top).toBe('');
    } finally { stop(); }
  });

  it('records selection and save failures, back, and cancellation without page data', async () => {
    document.body.innerHTML = '<img class="picture"><div><input class="same"></div><div><input class="same"></div>';
    const record = vi.fn();
    const save = vi.fn(async () => { throw new Error('SECRET storage error'); });
    const stop = startBindingPicker({ kind: 'text', locale: 'en', validate: async () => 'ok', save, record, onFinish: () => undefined });
    try {
      const shadow = document.querySelector('[data-local-captcha-binding]')!.shadowRoot!;
      const image = document.querySelector('img')!;
      const field = document.querySelector('input')!;
      image.click();
      field.click();
      expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ event: 'rejected', step: 'field', reason: 'selector-unavailable', tag: 'input', attributes: ['class'], sameTagCount: 2, closestMatchCount: 2 }));
      expect(shadow.querySelector('[data-error]')!.textContent).toContain('Settings → Diagnostics');
      expect(shadow.querySelector('[data-error]')!.firstChild!.textContent).toBe('Target not unique');
      expect(shadow.querySelector<HTMLElement>('[data-instruction]')!.hidden).toBe(true);
      shadow.querySelector<HTMLButtonElement>('[data-back]')!.click();
      expect(shadow.querySelector('[data-error]')!.textContent).toBe('');
      expect(shadow.querySelector<HTMLElement>('[data-instruction]')!.hidden).toBe(false);
      expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ event: 'back', step: 'image' }));
      image.click();
      field.placeholder = 'SECRET field label';
      field.value = 'SECRET typed content';
      field.click();
      shadow.querySelector<HTMLButtonElement>('[data-save]')!.click();
      await vi.waitFor(() => expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ event: 'failed', step: 'confirm', reason: 'save-failed' })));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ event: 'cancelled', reason: 'escape' }));
      expect(JSON.stringify(record.mock.calls)).not.toContain('SECRET');
    } finally { stop(); }
  });

  it('reports an unrecognized structure separately from changed targets', async () => {
    document.body.append(document.createRange().createContextualFragment(markup));
    const save = vi.fn(async () => undefined);
    const record = vi.fn();
    const stop = startBindingPicker({ kind: 'text', locale: 'en', validate: async () => 'unsupported', save, record, onFinish: () => undefined });
    try {
      const shadow = document.querySelector('[data-local-captcha-binding]')!.shadowRoot!;
      document.querySelector('img')!.click();
      document.querySelector<HTMLInputElement>('input[name=answer]')!.click();
      shadow.querySelector<HTMLButtonElement>('[data-save]')!.click();
      await vi.waitFor(() => expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ event: 'failed', step: 'confirm', reason: 'unsupported-structure' })));
      expect(save).not.toHaveBeenCalled();
      expect(shadow.querySelector('[data-error]')!.textContent).toContain('drag structure isn’t recognized');
      expect(shadow.querySelector('[data-error]')!.textContent).not.toContain('targets changed');
    } finally { stop(); }
  });

  it('scopes bindings to the origin and path while discarding query parameters and fragments', () => {
    expect(bindingScope('https://example.test/login?token=private#password')).toBe(binding.scope);
    expect(pageBinding([binding], 'text', 'https://example.test/login?q=next')).toEqual(binding);
    for (const url of ['http://example.test/login', 'https://example.test:8443/login', 'https://example.test/account']) expect(pageBinding([binding], 'text', url)).toBeUndefined();
  });

  it('rejects hidden, disabled, and password inputs', () => {
    document.body.innerHTML = markup;
    const field = resolveTextBinding(binding)!.field as HTMLInputElement;
    field.type = 'password';
    expect(resolveTextBinding(binding)).toBeUndefined();
    field.type = 'text';
    field.disabled = true;
    expect(resolveTextBinding(binding)).toBeUndefined();
    field.disabled = false;
    document.querySelector<HTMLElement>('#dialog')!.hidden = true;
    expect(resolveTextBinding(binding)).toBeUndefined();
  });

  it.each(['fill', 'low-confidence', 'disabled-fill', 'nonempty'] as const)('uses the bound field with the existing %s policy', async (mode) => {
    document.body.innerHTML = markup;
    const { image, field } = resolveTextBinding(binding)!;
    if (mode === 'nonempty') field.value = 'user input';
    const workflow = createCaptchaWorkflow({
      acquire,
      boundField: () => resolveTextBinding(binding)?.field ?? null,
      autoFillEnabled: () => mode !== 'disabled-fill',
      recognize: async () => [{ mode: 'digits', text: '8642', confidence: mode === 'low-confidence' ? .1 : .99 }],
    });
    await expect(workflow.run(image, 'automatic')).resolves.toMatchObject({ state: mode === 'fill' ? 'filled' : 'needs_confirmation' });
    expect(field.value).toBe(mode === 'fill' ? '8642' : mode === 'nonempty' ? 'user input' : '');
    expect(document.querySelector<HTMLInputElement>('#distractor')!.value).toBe('');
  });

  it('discards an OCR result if the bound input is replaced while recognition is running', async () => {
    document.body.innerHTML = markup;
    const { image, field } = resolveTextBinding(binding)!;
    const workflow = createCaptchaWorkflow({
      acquire,
      boundField: () => resolveTextBinding(binding)?.field ?? null,
      recognize: async () => {
        field.replaceWith(field.cloneNode());
        return [{ mode: 'digits', text: '8642', confidence: .99 }];
      },
    });
    await expect(workflow.run(image, 'automatic')).resolves.toMatchObject({ state: 'stale' });
    expect(resolveTextBinding(binding)!.field.value).toBe('');
  });

  it('waits for the bound popup instead of processing another candidate', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<form>captcha<img alt="captcha" width="120" height="40"><input aria-label="captcha"></form>';
    const run = vi.fn(async () => ({ state: 'filled' as const, candidateId: 'image', fieldId: 'field', displayText: '8642', fillValue: '8642' }));
    const observer = observeCaptchaImages({ run }, document, { boundImage: () => resolveTextBinding(binding)?.image ?? null });
    expect(run).not.toHaveBeenCalled();
    document.body.insertAdjacentHTML('beforeend', markup);
    await vi.advanceTimersByTimeAsync(200);
    expect(run).toHaveBeenCalledExactlyOnceWith(resolveTextBinding(binding)!.image, 'automatic');
    observer.disconnect();
  });

  it('discovers explicitly selected slider parts without CAPTCHA naming hints and rechecks geometry', async () => {
    document.body.innerHTML = '<section><img id="picture" src="data:image/png;base64,AQ=="><div id="rail"><div id="knob"></div></div></section>';
    const image = document.querySelector('#picture')!;
    const track = document.querySelector('#rail')!;
    const handle = document.querySelector('#knob')!;
    for (const [element, y, width, height] of [[image, 20, 300, 160], [track, 190, 300, 40], [handle, 190, 40, 40]] as const) {
      element.getBoundingClientRect = () => ({ x: 20, y, width, height, left: 20, top: y, right: 20 + width, bottom: y + height, toJSON: () => ({}) });
    }
    const rule: CaptchaBinding = { kind: 'slider', scope: binding.scope, image: '#picture', track: '#rail', handle: '#knob' };
    await expect(discoverSliderChallenge()).resolves.toMatchObject({ state: 'not-found' });
    const parts = resolveSliderBinding(rule)!;
    await expect(discoverSliderChallenge(document, parts)).resolves.toMatchObject({ state: 'ready', challenge: { handle: { width: 40 }, image: { width: 300 } } });
    handle.getBoundingClientRect = () => ({ x: 500, y: 190, width: 40, height: 40, left: 500, top: 190, right: 540, bottom: 230, toJSON: () => ({}) });
    await expect(discoverSliderChallenge(document, parts)).resolves.toEqual({ state: 'unsupported' });
  });

  it('accepts a bound slider whose control overlays its track as a sibling with an unusual layout', async () => {
    document.body.innerHTML = '<section><div id="rail"></div><div id="knob"></div><img id="picture"></section>';
    const track = document.querySelector('#rail')!;
    const handle = document.querySelector('#knob')!;
    const image = document.querySelector('#picture')!;
    for (const [element, rect] of [
      [track, { x: 20, y: 20, width: 320, height: 48 }],
      [handle, { x: 22, y: 22, width: 120, height: 44 }],
      [image, { x: 20, y: 90, width: 320, height: 160 }],
    ] as const) {
      element.getBoundingClientRect = () => ({ ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) });
    }
    const parts = resolveSliderBinding({ kind: 'slider', scope: binding.scope, image: '#picture', track: '#rail', handle: '#knob' });

    expect(parts).toBeDefined();
    await expect(discoverSliderChallenge(document, parts)).resolves.toMatchObject({
      state: 'ready',
      challenge: { image: { width: 320 }, track: { width: 320 }, handle: { width: 120 } },
    });
  });

  it('selects a slider control when its icon receives the click', async () => {
    document.body.innerHTML = '<section><canvas class="bg"></canvas><div class="slider-wrap"><button class="slider"><span class="slider-icon"></span></button></div></section>';
    const image = document.querySelector('canvas')!;
    const track = document.querySelector('.slider-wrap')!;
    const handle = document.querySelector('.slider')!;
    const icon = document.querySelector<HTMLElement>('.slider-icon')!;
    for (const [element, rect] of [[image, { x: 20, y: 20, width: 320, height: 180 }], [track, { x: 20, y: 210, width: 320, height: 44 }], [handle, { x: 20, y: 210, width: 50, height: 36 }], [icon, { x: 35, y: 220, width: 20, height: 20 }]] as const) {
      element.getBoundingClientRect = () => ({ ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) });
    }
    const save = vi.fn(async (_binding: CaptchaBinding) => undefined);
    const stop = startBindingPicker({ kind: 'slider', locale: 'en', validate: async () => 'ok', save, onFinish: () => undefined });
    try {
      const shadow = document.querySelector('[data-local-captcha-binding]')!.shadowRoot!;
      expect(shadow.querySelector('[data-progress]')!.textContent).toBe('1/3');
      expect(shadow.querySelector('[data-instruction]')!.textContent).toBe('Select puzzle background');
      image.click();
      expect(shadow.querySelector('[data-progress]')!.textContent).toBe('2/3');
      expect(shadow.querySelector('[data-instruction]')!.textContent).toBe('Select drag handle');
      icon.click();
      track.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(shadow.querySelector('[data-progress]')!.textContent).toBe('3/3');
      shadow.querySelector<HTMLButtonElement>('[data-save]')!.click();
      await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
      expect(save.mock.calls[0]?.[0]).toMatchObject({ kind: 'slider', image: 'canvas.bg', handle: 'button.slider', track: 'div.slider-wrap' });
    } finally { stop(); }
  });

  it('auto-infers the slider track after selecting background and handle and supports Enter to save', async () => {
    document.body.innerHTML = '<div id="widget"><canvas></canvas><canvas></canvas><div class="rail"><div class="knob"></div></div></div>';
    const canvases = document.querySelectorAll('canvas');
    const bgCanvas = canvases[0]!;
    const sliceCanvas = canvases[1]!;
    const track = document.querySelector<HTMLElement>('.rail')!;
    const handle = document.querySelector<HTMLElement>('.knob')!;
    for (const [element, rect] of [[bgCanvas, { x: 20, y: 20, width: 300, height: 160 }], [sliceCanvas, { x: 20, y: 20, width: 60, height: 60 }], [track, { x: 20, y: 190, width: 300, height: 40 }], [handle, { x: 20, y: 190, width: 40, height: 40 }]] as const) {
      element.getBoundingClientRect = () => ({ ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) });
    }
    const save = vi.fn(async (_binding: CaptchaBinding) => undefined);
    const stop = startBindingPicker({ kind: 'slider', locale: 'zh_CN', validate: async () => 'ok', save, onFinish: () => undefined });
    try {
      const shadow = document.querySelector('[data-local-captcha-binding]')!.shadowRoot!;
      bgCanvas.click();
      handle.click();
      expect(shadow.querySelector<HTMLButtonElement>('[data-save]')!.hidden).toBe(false);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
      expect(save.mock.calls[0]?.[0]).toMatchObject({
        kind: 'slider',
        image: 'div#widget > canvas:nth-of-type(1)',
        handle: 'div.knob',
        track: 'div.rail',
      });
    } finally { stop(); }
  });

  it('intercepts selection clicks, saves only on confirmation, and removes its UI on Escape', async () => {
    document.body.innerHTML = markup;
    const save = vi.fn(async () => undefined);
    const onFinish = vi.fn();
    const pageClick = vi.fn();
    document.querySelector('img')!.addEventListener('click', pageClick);
    const stop = startBindingPicker({ kind: 'text', locale: 'en', validate: async () => 'ok', save, onFinish, record: () => { throw new Error('Recorder unavailable'); } });
    (document.querySelector('img') as HTMLElement).click();
    document.querySelector<HTMLInputElement>('input')!.click();
    expect(pageClick).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    const shadow = document.querySelector('[data-local-captcha-binding]')!.shadowRoot!;
    expect(shadow.querySelector('[data-instruction]')!.textContent).toBe('Check targets');
    shadow.querySelector<HTMLButtonElement>('[data-save]')!.click();
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(document.querySelector('[data-local-captcha-binding]')).toBeNull());
    stop();
    expect(onFinish).toHaveBeenCalledOnce();
    startBindingPicker({ kind: 'text', locale: 'en', validate: async () => 'ok', save, onFinish });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('[data-local-captcha-binding]')).toBeNull();
    expect(save).toHaveBeenCalledOnce();
  });

  function confirmSelection(save: (binding: CaptchaBinding) => Promise<void>, validate: () => Promise<'ok'> = async () => 'ok') {
    document.body.innerHTML = markup;
    const events: BindingDiagnostic[] = [];
    const onFinish = vi.fn();
    const stop = startBindingPicker({ kind: 'text', locale: 'en', attemptId: 'test-one', validate, save, onFinish, record: event => events.push(event) });
    const shadow = document.querySelector('[data-local-captcha-binding]')!.shadowRoot!;
    document.querySelector('img')!.click();
    document.querySelector<HTMLInputElement>('input')!.click();
    const button = shadow.querySelector<HTMLButtonElement>('[data-save]')!;
    button.click();
    return { events, onFinish, stop, button, shadow };
  }

  it('stops before writing if the picker closes during validation', async () => {
    const validation = Promise.withResolvers<'ok'>();
    const save = vi.fn(async () => undefined);
    const { stop, events, button, onFinish } = confirmSelection(save, () => validation.promise);
    stop();
    validation.resolve('ok');
    await validation.promise;
    button.click();
    expect(save).not.toHaveBeenCalled();
    expect(events.map(e => e.event)).toEqual(['started', 'selected', 'selected', 'cancelled']);
    expect(onFinish).toHaveBeenCalledOnce();
  });

  it('asks for reselection when a field disappears during validation', async () => {
    const validation = Promise.withResolvers<'ok'>();
    const save = vi.fn(async () => undefined);
    const { stop, events, button } = confirmSelection(save, () => validation.promise);
    try {
      document.querySelector('input')!.remove();
      validation.resolve('ok');
      await validation.promise;
      expect(save).not.toHaveBeenCalled();
      expect(events.at(-1)).toMatchObject({ event: 'failed', reason: 'target-changed' });
      expect(button.disabled).toBe(false);
    } finally { stop(); }
  });

  it.each([true, false])('waits for an issued write when the dialog disappears (success: %s)', async success => {
    const write = Promise.withResolvers<void>();
    const save = vi.fn(() => write.promise);
    const { stop, events, onFinish, button } = confirmSelection(save);
    button.click();
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    stop();
    expect(events.map(e => e.event)).toEqual(['started', 'selected', 'selected']);
    if (success) write.resolve(); else write.reject(new Error('storage-write-failed'));
    await write.promise.catch(() => undefined);
    expect(events.slice(3).map(e => e.event)).toEqual(success ? ['saved'] : ['failed', 'cancelled']);
    expect(onFinish).toHaveBeenCalledOnce();
    expect(onFinish).toHaveBeenCalledWith(undefined);
  });

  it('retries a failed write with the original selection and one attempt', async () => {
    const save = vi.fn(async (_binding: CaptchaBinding) => undefined).mockRejectedValueOnce(new Error('storage-write-failed'));
    const { events, button, onFinish, stop } = confirmSelection(save);
    try {
      await vi.waitFor(() => expect(button.getAttribute('aria-label')).toBe('Retry'));
      expect(button.querySelector('[data-short]')?.textContent).toBe('Retry');
      button.click();
      button.click();
      await vi.waitFor(() => expect(onFinish).toHaveBeenCalledOnce());
      expect(save.mock.calls).toHaveLength(2);
      expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
      expect(events.map(e => e.event)).toEqual(['started', 'selected', 'selected', 'failed', 'saved']);
      expect(events.every(e => e.attemptId === 'test-one')).toBe(true);
    } finally { stop(); }
  });

  it('keeps one attempt when a failed write is retried after going back', async () => {
    const save = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('storage-write-failed'));
    const { events, button, shadow, stop } = confirmSelection(save);
    try {
      await vi.waitFor(() => expect(button.disabled).toBe(false));
      expect(shadow.querySelector('[data-error]')!.textContent).toContain('Try again');
      shadow.querySelector<HTMLButtonElement>('[data-back]')!.click();
      document.querySelector<HTMLInputElement>('#distractor')!.click();
      expect(button.getAttribute('aria-label')).toBe('Save & recognize');
      button.click();
      await vi.waitFor(() => expect(events.at(-1)?.event).toBe('saved'));
      expect(events.map(e => e.event)).toEqual(['started', 'selected', 'selected', 'failed', 'back', 'selected', 'saved']);
      expect(events.every(e => e.attemptId === 'test-one')).toBe(true);
    } finally { stop(); }
  });

  it('closes the picker once on pagehide even if the page is cached', () => {
    const record = vi.fn();
    const stop = startBindingPicker({ kind: 'text', locale: 'en', validate: async () => 'ok', save: vi.fn(), record, onFinish: vi.fn() });
    window.dispatchEvent(new Event('pagehide'));
    stop();
    expect(record).toHaveBeenCalledTimes(2);
    expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ event: 'cancelled', reason: 'page-closed' }));
  });

  it('cancels selection when the page replaces its dialog', async () => {
    document.body.innerHTML = `<dialog>${markup}</dialog>`;
    const dialog = document.querySelector<HTMLDialogElement>('dialog')!;
    dialog.showModal();
    const save = vi.fn(async () => undefined);
    const onFinish = vi.fn();
    startBindingPicker({ kind: 'text', locale: 'en', validate: async () => 'ok', save, onFinish });
    document.body.replaceChildren();
    await vi.waitFor(() => expect(onFinish).toHaveBeenCalledOnce());
    expect(save).not.toHaveBeenCalled();
  });
});
