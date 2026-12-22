import { describe, expect, it } from 'vitest';

import { discoverSliderChallenge, observeSliderOutcome, sliderActivationAllowed, sliderOutcomeText, visibleSliderInteractionTarget } from '../../src/slider/challenge-discovery';

describe('slider challenge outcome', () => {
  it('reports a removed challenge as absent so the solver can confirm it across observations', async () => {
    document.body.innerHTML = '';
    await expect(observeSliderOutcome('before')).resolves.toBe('absent');
  });

  it('ignores success text outside the tracked CAPTCHA', async () => {
    document.body.innerHTML = '<div role="status" class="success" style="display:block;visibility:visible;opacity:1">Success</div>';
    const result = document.querySelector<HTMLElement>('[role="status"]')!;
    result.getBoundingClientRect = () => ({ x: 10, y: 10, left: 10, top: 10, right: 210, bottom: 40, width: 200, height: 30, toJSON: () => ({}) });

    await expect(observeSliderOutcome('before')).resolves.toBe('absent');
  });

  it('recognizes the visible GeeTest score for a ready challenge', async () => {    document.body.innerHTML = '<div class="geetest_captcha"><div role="status" class="geetest_result" style="display:block;visibility:visible;opacity:1">0.8 s. You beat 99% of users</div><img data-slider-image><div data-slider-piece></div><div data-slider-track><button data-slider-handle></button></div></div>';
    const root = document.querySelector('.geetest_captcha')!;
    const result = root.querySelector<HTMLElement>('[role="status"]')!;
    const image = root.querySelector('[data-slider-image]')!;
    const piece = root.querySelector('[data-slider-piece]')!;
    const track = root.querySelector('[data-slider-track]')!;
    const handle = root.querySelector('[data-slider-handle]')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 0, y: 0, width: 260, height: 160 }], [result, { x: 10, y: 10, width: 200, height: 30 }],
      [image, { x: 0, y: 0, width: 260, height: 110 }], [piece, { x: 8, y: 42, width: 38, height: 38 }],
      [track, { x: 0, y: 120, width: 260, height: 40 }], [handle, { x: 0, y: 120, width: 38, height: 38 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    const discovery = await discoverSliderChallenge();
    if (discovery.state !== 'ready') throw new Error(`Expected ready discovery, received ${discovery.state}`);
    await expect(observeSliderOutcome(discovery.challenge.revision, document)).resolves.toBe('success');
  });

  it('reads a verdict phrase from the challenge container, not only status-like elements', async () => {
    document.body.innerHTML = '<div class="vc-captcha-verify"><div class="vc-captcha-tip">验证通过</div><img data-slider-image><div data-slider-piece></div><div data-slider-track><button data-slider-handle></button></div></div>';
    const root = document.querySelector('.vc-captcha-verify')!;
    const tip = root.querySelector('.vc-captcha-tip')!;
    const image = root.querySelector('[data-slider-image]')!;
    const piece = root.querySelector('[data-slider-piece]')!;
    const track = root.querySelector('[data-slider-track]')!;
    const handle = root.querySelector('[data-slider-handle]')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 0, y: 0, width: 260, height: 160 }], [tip, { x: 10, y: 10, width: 200, height: 30 }],
      [image, { x: 0, y: 0, width: 260, height: 110 }], [piece, { x: 8, y: 42, width: 38, height: 38 }],
      [track, { x: 0, y: 120, width: 260, height: 40 }], [handle, { x: 0, y: 120, width: 38, height: 38 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    const discovery = await discoverSliderChallenge();
    if (discovery.state !== 'ready') throw new Error(`Expected ready discovery, received ${discovery.state}`);
    await expect(observeSliderOutcome(discovery.challenge.revision, document)).resolves.toBe('success');
    expect(sliderOutcomeText(document)).toContain('验证通过');
  });

  it('does not accept retained success text after the tracked challenge disappears', async () => {
    document.body.innerHTML = '<div data-slider-captcha><div role="status" class="success" style="display:block;visibility:visible;opacity:1">Success</div><div data-slider-image></div><div data-slider-piece></div><div data-slider-track><button data-slider-handle></button></div></div>';
    const root = document.querySelector('[data-slider-captcha]')!;
    const status = root.querySelector<HTMLElement>('[role="status"]')!;
    const image = root.querySelector('[data-slider-image]')!;
    const piece = root.querySelector('[data-slider-piece]')!;
    const track = root.querySelector('[data-slider-track]')!;
    const handle = root.querySelector('[data-slider-handle]')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 0, y: 0, width: 260, height: 160 }],
      [status, { x: 10, y: 10, width: 100, height: 24 }],
      [image, { x: 0, y: 0, width: 260, height: 110 }],
      [piece, { x: 8, y: 42, width: 38, height: 38 }],
      [track, { x: 0, y: 120, width: 260, height: 40 }],
      [handle, { x: 0, y: 120, width: 38, height: 38 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    const before = await discoverSliderChallenge();
    if (before.state !== 'ready') throw new Error(`Expected ready discovery, received ${before.state}`);
    root.removeChild(piece);
    root.removeChild(track);

    await expect(observeSliderOutcome(before.challenge.revision, document)).resolves.toBe('absent');
  });

  it('reports a changed picture without a verdict as uncertain, not as a rejection', async () => {
    // Vendors that bake the piece into the background change the bytes on success too: a new
    // revision is a different picture, never evidence that the previous drag was rejected.
    document.body.innerHTML = '<div data-slider-captcha><div data-slider-status></div><div data-slider-image></div><div data-slider-piece></div><div data-slider-track><button data-slider-handle></button></div></div>';
    const root = document.querySelector('[data-slider-captcha]')!;
    const image = root.querySelector('[data-slider-image]')!;
    const piece = root.querySelector('[data-slider-piece]')!;
    const track = root.querySelector('[data-slider-track]')!;
    const handle = root.querySelector('[data-slider-handle]')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 0, y: 0, width: 260, height: 160 }],
      [image, { x: 0, y: 0, width: 260, height: 110 }],
      [piece, { x: 8, y: 42, width: 38, height: 38 }],
      [track, { x: 0, y: 120, width: 260, height: 40 }],
      [handle, { x: 0, y: 120, width: 38, height: 38 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    const discovery = await discoverSliderChallenge();
    if (discovery.state !== 'ready') throw new Error(`Expected ready discovery, received ${discovery.state}`);
    await expect(observeSliderOutcome(discovery.challenge.revision)).resolves.toBe('pending');
    await expect(observeSliderOutcome('a-different-picture')).resolves.toBe('uncertain');
  });

  it('reports a widget that collapsed back to its trigger as gone, not rejected', async () => {
    document.body.innerHTML = '<div class="geetest_captcha" style="display:block;visibility:visible;opacity:1"><img data-slider-image style="display:block;visibility:visible;opacity:1" src="data:image/png;base64,AQ=="><div data-slider-piece style="display:block;visibility:visible;opacity:1"></div><div data-slider-track style="display:block;visibility:visible;opacity:1"><button data-slider-handle style="display:block;visibility:visible;opacity:1"></button></div></div>';
    const root = document.querySelector('.geetest_captcha')!;
    const image = root.querySelector('[data-slider-image]')!;
    const piece = root.querySelector('[data-slider-piece]')!;
    const track = root.querySelector('[data-slider-track]')!;
    const handle = root.querySelector('[data-slider-handle]')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 0, y: 0, width: 260, height: 160 }],
      [image, { x: 0, y: 0, width: 260, height: 110 }],
      [piece, { x: 8, y: 42, width: 38, height: 38 }],
      [track, { x: 0, y: 120, width: 260, height: 40 }],
      [handle, { x: 0, y: 120, width: 38, height: 38 }],
    ]);
    for (const [element, rect] of rects) element.getBoundingClientRect = () => ({
      ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}),
    });
    const before = await discoverSliderChallenge();
    if (before.state !== 'ready') throw new Error(`Expected ready discovery, received ${before.state}`);

    // The vendor replaces the expanded challenge with its "Click to verify" trigger; that is not a rejection.
    root.replaceChildren();
    root.append(document.createRange().createContextualFragment('<div class="geetest_btn_click" style="display:block;visibility:visible;opacity:1">Click to verify</div>'));
    const trigger = root.querySelector('.geetest_btn_click')!;
    trigger.getBoundingClientRect = () => ({ x: 0, y: 0, width: 260, height: 50, left: 0, top: 0, right: 260, bottom: 50, toJSON: () => ({}) });

    await expect(observeSliderOutcome(before.challenge.revision, document)).resolves.toBe('absent');
  });

  it('keeps challenge identity stable while the handle and piece move', async () => {
    document.body.innerHTML = '<div data-slider-captcha style="display:block;visibility:visible;opacity:1"><img data-slider-image style="display:block;visibility:visible;opacity:1" src="data:image/png;base64,AQ=="><div data-slider-piece style="display:block;visibility:visible;opacity:1"></div><div data-slider-track style="display:block;visibility:visible;opacity:1"><button data-slider-handle style="display:block;visibility:visible;opacity:1"></button></div></div>';
    const root = document.querySelector('[data-slider-captcha]')!;
    const image = root.querySelector('[data-slider-image]')!;
    const piece = root.querySelector('[data-slider-piece]')!;
    const track = root.querySelector('[data-slider-track]')!;
    const handle = root.querySelector('[data-slider-handle]')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 0, y: 0, width: 260, height: 160 }],
      [image, { x: 0, y: 0, width: 260, height: 110 }],
      [piece, { x: 8, y: 42, width: 38, height: 38 }],
      [track, { x: 0, y: 120, width: 260, height: 40 }],
      [handle, { x: 0, y: 120, width: 38, height: 38 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    const before = await discoverSliderChallenge();
    if (before.state !== 'ready') throw new Error(`Expected ready discovery, received ${before.state}`);
    rects.set(handle, { x: 182, y: 120, width: 38, height: 38 });
    rects.set(piece, { x: 190, y: 42, width: 38, height: 38 });
    const after = await discoverSliderChallenge();

    if (after.state !== 'ready') throw new Error(`Expected ready discovery, received ${after.state}`);
    expect(after.challenge.revision).toBe(before.challenge.revision);
    await expect(observeSliderOutcome(before.challenge.revision, document)).resolves.toBe('pending');

    (image as HTMLImageElement).src = 'data:image/png;base64,Ag==';
    const refreshed = await discoverSliderChallenge();
    if (refreshed.state !== 'ready') throw new Error(`Expected ready discovery, received ${refreshed.state}`);
    expect(refreshed.challenge.revision).not.toBe(before.challenge.revision);
  });

  it('discovers a provider-neutral puzzle from semantics and geometry', async () => {
    document.body.innerHTML = '<div class="verification-widget"><div class="puzzle-background"></div><div class="puzzle-piece"></div><div class="drag-bar"><button class="drag-thumb"></button></div></div>';
    const root = document.querySelector('.verification-widget')!;
    const image = document.querySelector('.puzzle-background')!;
    const piece = document.querySelector('.puzzle-piece')!;
    const track = document.querySelector('.drag-bar')!;
    const handle = document.querySelector('.drag-thumb')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 30, y: 20, width: 320, height: 220 }],
      [image, { x: 30, y: 20, width: 320, height: 160 }],
      [piece, { x: 42, y: 76, width: 44, height: 44 }],
      [track, { x: 30, y: 194, width: 320, height: 40 }],
      [handle, { x: 30, y: 192, width: 44, height: 44 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    const discovery = await discoverSliderChallenge();

    expect(discovery).toMatchObject({
      state: 'ready',
      challenge: {
        provider: 'generic',
        image: { x: 30, y: 20, width: 320, height: 160 },
        piece: { x: 42, y: 76, width: 44, height: 44 },
        track: { x: 30, y: 194, width: 320, height: 40 },
        handle: { x: 30, y: 192, width: 44, height: 44 },
      },
    });
  });

  it.each(['puzzle-slice', 'gap'])('extracts the piece mask from a full-size %s canvas layer', async (pieceClass) => {
    document.body.innerHTML = `<div class="verification-widget"><canvas class="puzzle-background"></canvas><canvas class="${pieceClass}"></canvas><div class="drag-bar"><button class="drag-thumb"></button></div></div>`;
    const root = document.querySelector('.verification-widget')!;
    const image = document.querySelector<HTMLCanvasElement>('.puzzle-background')!;
    const slice = document.querySelector<HTMLCanvasElement>(`.${pieceClass}`)!;
    const track = document.querySelector('.drag-bar')!;
    const handle = document.querySelector('.drag-thumb')!;
    image.width = 260;
    image.height = 110;
    slice.width = 260;
    slice.height = 110;
    const pixels = new Uint8ClampedArray(slice.width * slice.height * 4);
    for (let y = 30; y < 70; y += 1) for (let x = 10; x < 50; x += 1) {
      const index = (y * slice.width + x) * 4;
      pixels[index] = 120;
      pixels[index + 1] = 150;
      pixels[index + 2] = 180;
      pixels[index + 3] = 255;
    }
    Object.defineProperty(slice, 'getContext', { value: () => ({ getImageData: () => ({ width: slice.width, height: slice.height, data: pixels }) }) });
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 30, y: 20, width: 260, height: 160 }],
      [image, { x: 30, y: 20, width: 260, height: 110 }],
      [slice, { x: 30, y: 20, width: 260, height: 110 }],
      [track, { x: 30, y: 140, width: 260, height: 40 }],
      [handle, { x: 30, y: 138, width: 44, height: 44 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    const discovery = await discoverSliderChallenge();

    expect(discovery).toMatchObject({
      state: 'ready',
      challenge: {
        piece: { x: 40, y: 50, width: 40, height: 40 },
        pieceMask: { offsetX: 10, offsetY: 30, width: 40, height: 40, alphaWidth: 40, alphaHeight: 40 },
      },
    });
  });

  it('selects the GeeTest gap background and its hidden full-background canvas', async () => {
    document.body.innerHTML = '<div class="geetest_panel"><canvas class="geetest_canvas_fullbg"></canvas><canvas class="geetest_canvas_bg"></canvas><canvas class="geetest_canvas_slice"></canvas><div class="geetest_slider"><button class="geetest_slider_button"></button></div></div>';
    const root = document.querySelector('.geetest_panel')!;
    const fullBackground = document.querySelector<HTMLCanvasElement>('.geetest_canvas_fullbg')!;
    const gapBackground = document.querySelector<HTMLCanvasElement>('.geetest_canvas_bg')!;
    const slice = document.querySelector<HTMLCanvasElement>('.geetest_canvas_slice')!;
    const track = document.querySelector('.geetest_slider')!;
    const handle = document.querySelector('.geetest_slider_button')!;
    for (const canvas of [fullBackground, gapBackground, slice]) {
      canvas.width = 260;
      canvas.height = 110;
    }
    Object.defineProperty(fullBackground, 'toDataURL', { value: () => 'data:image/png;base64,FULL' });
    Object.defineProperty(gapBackground, 'toDataURL', { value: () => 'data:image/png;base64,GAP' });
    Object.defineProperty(slice, 'getContext', { value: () => ({ getImageData: () => ({ width: 260, height: 110, data: new Uint8ClampedArray(260 * 110 * 4) }) }) });
    fullBackground.style.display = 'none';
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 30, y: 20, width: 260, height: 160 }],
      [fullBackground, { x: 0, y: 0, width: 0, height: 0 }],
      [gapBackground, { x: 30, y: 20, width: 260, height: 110 }],
      [slice, { x: 30, y: 20, width: 260, height: 110 }],
      [track, { x: 30, y: 140, width: 260, height: 40 }],
      [handle, { x: 30, y: 138, width: 44, height: 44 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    await expect(discoverSliderChallenge()).resolves.toMatchObject({
      state: 'ready',
      challenge: {
        provider: 'geetest',
        backgroundDataUrl: 'data:image/png;base64,GAP',
        referenceBackgroundDataUrl: 'data:image/png;base64,FULL',
      },
    });
  });

  it('discovers the visible GeeTest v3 slide layout used by the official demo', async () => {
    document.body.innerHTML = '<div class="geetest_widget"><div class="geetest_bg"></div><div class="geetest_slice"></div><div class="geetest_track"><div class="geetest_slider"></div></div></div>';
    const root = document.querySelector('.geetest_widget')!;
    const image = document.querySelector('.geetest_bg')!;
    const piece = document.querySelector('.geetest_slice')!;
    const track = document.querySelector('.geetest_track')!;
    const handle = document.querySelector('.geetest_slider')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 30, y: 20, width: 260, height: 160 }],
      [image, { x: 30, y: 20, width: 260, height: 110 }],
      [piece, { x: 60, y: 50, width: 44, height: 44 }],
      [track, { x: 30, y: 140, width: 260, height: 40 }],
      [handle, { x: 30, y: 138, width: 44, height: 44 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    await expect(discoverSliderChallenge()).resolves.toMatchObject({
      state: 'ready',
      challenge: {
        provider: 'geetest-v4',
        image: { x: 30, y: 20, width: 260, height: 110 },
        piece: { x: 60, y: 50, width: 44, height: 44 },
        track: { x: 30, y: 140, width: 260, height: 40 },
        handle: { x: 30, y: 138, width: 44, height: 44 },
      },
    });
  });

  it('discovers an SDK structure whose handle and track use different vocabulary', async () => {
    document.body.innerHTML = '<div class="yidun_panel"><div class="yidun_bgimg"><img class="yidun_bg-img"></div><div class="yidun_jigsaw"></div><div class="yidun_control"><div class="yidun_slide_indicator"></div><div class="yidun_slider"><span class="yidun_slider__icon"></span></div></div></div>';
    const root = document.querySelector('.yidun_panel')!;
    const imageContainer = document.querySelector('.yidun_bgimg')!;
    const image = document.querySelector('.yidun_bg-img')!;
    const piece = document.querySelector('.yidun_jigsaw')!;
    const track = document.querySelector('.yidun_control')!;
    const handle = document.querySelector('.yidun_slider')!;
    const icon = document.querySelector('.yidun_slider__icon')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 50, y: 202, width: 320, height: 44 }],
      [imageContainer, { x: 50, y: 30, width: 320, height: 160 }],
      [image, { x: 50, y: 30, width: 320, height: 160 }],
      [piece, { x: 58, y: 82, width: 46, height: 46 }],
      [track, { x: 50, y: 202, width: 320, height: 44 }],
      [handle, { x: 50, y: 202, width: 44, height: 44 }],
      [icon, { x: 62, y: 214, width: 20, height: 20 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    const discovery = await discoverSliderChallenge();

    expect(discovery).toMatchObject({
      state: 'ready',
      challenge: {
        provider: 'yidun',
        challenge: { x: 50, y: 30, width: 320, height: 216 },
        image: { x: 50, y: 30, width: 320, height: 160 },
        piece: { x: 58, y: 82, width: 46, height: 46 },
        track: { x: 50, y: 202, width: 320, height: 44 },
        handle: { x: 50, y: 202, width: 44, height: 44 },
      },
    });
  });

  it('discovers an Aliyun popup puzzle from its public component identifiers', async () => {
    document.body.innerHTML = '<div id="aliyunCaptcha-window-popup" class="window-show"><div id="aliyunCaptcha-img-box" class="puzzle"><img id="aliyunCaptcha-img" class="puzzle" src="data:image/png;base64,AQ=="><img id="aliyunCaptcha-puzzle" src="data:image/png;base64,Ag=="></div><div id="aliyunCaptcha-sliding-body" class="null"><div id="aliyunCaptcha-sliding-slider" class="slider-move initial"></div><div id="aliyunCaptcha-sliding-text-box" class="aliyunCaptcha-sliding-text-box">拖动滑块完成拼图</div></div></div>';
    const root = document.querySelector('#aliyunCaptcha-window-popup')!;
    const imageBox = document.querySelector('#aliyunCaptcha-img-box')!;
    const image = document.querySelector('#aliyunCaptcha-img')!;
    const piece = document.querySelector('#aliyunCaptcha-puzzle')!;
    const track = document.querySelector('#aliyunCaptcha-sliding-body')!;
    const handle = document.querySelector('#aliyunCaptcha-sliding-slider')!;
    const textBox = document.querySelector('#aliyunCaptcha-sliding-text-box')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 474, y: 240, width: 332, height: 329 }],
      [imageBox, { x: 490, y: 296, width: 300, height: 200 }],
      [image, { x: 490, y: 296, width: 300, height: 200 }],
      [piece, { x: 490, y: 296, width: 52, height: 200 }],
      [track, { x: 490, y: 504, width: 300, height: 40 }],
      [handle, { x: 490, y: 504, width: 40, height: 40 }],
      [textBox, { x: 490, y: 504, width: 300, height: 40 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    await expect(discoverSliderChallenge()).resolves.toMatchObject({
      state: 'ready',
      challenge: {
        provider: 'aliyun',
        challenge: { x: 474, y: 240, width: 332, height: 329 },
        image: { x: 490, y: 296, width: 300, height: 200 },
        track: { x: 490, y: 504, width: 300, height: 40 },
        handle: { x: 490, y: 504, width: 40, height: 40 },
      },
    });
  });

  it('discovers a ByteDance image-slide puzzle inside its verification frame', async () => {
    document.body.innerHTML = '<div class="vc-captcha-verify slide"><div class="verify-image captcha-verify__img-wrapper"><img class="captcha-verify-image" src="data:image/png;base64,AQ=="><canvas class="captcha-verify-image"></canvas><div class="dragger-box"><div class="dragger-item"><img id="captcha-verify_img_slide" class="captcha-verify-image__slide" src="data:image/png;base64,Ag=="></div></div></div><div class="captcha-slider captcha_verify_slide--button"><button class="captcha-slider__button"></button></div></div>';
    const root = document.querySelector('.vc-captcha-verify')!;
    const image = document.querySelector('img.captcha-verify-image')!;
    const canvas = document.querySelector('canvas')!;
    const piece = document.querySelector('#captcha-verify_img_slide')!;
    const track = document.querySelector('.captcha-slider')!;
    const handle = document.querySelector('.captcha-slider__button')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 0, y: 0, width: 464, height: 350 }],
      [image, { x: 0, y: 0, width: 464, height: 288 }],
      [canvas, { x: 0, y: 0, width: 464, height: 288 }],
      [piece, { x: 8, y: 78, width: 52, height: 52 }],
      [track, { x: 0, y: 296, width: 464, height: 56 }],
      [handle, { x: 0, y: 298, width: 52, height: 52 }],
    ]);
    for (const [element, rect] of rects) element.getBoundingClientRect = () => ({
      ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}),
    });

    await expect(discoverSliderChallenge()).resolves.toMatchObject({
      state: 'ready',
      challenge: {
        provider: 'bytedance',
        image: { x: 0, y: 0, width: 464, height: 288 },
        piece: { x: 8, y: 78, width: 52, height: 52 },
        track: { x: 0, y: 296, width: 464, height: 56 },
        handle: { x: 0, y: 298, width: 52, height: 52 },
      },
    });
  });

  it('uses the handle to activate a collapsed puzzle before its image is visible', async () => {
    document.body.innerHTML = '<div class="verification-widget"><div class="drag-control">Drag to verify<div class="drag-thumb"></div></div></div>';
    const root = document.querySelector('.verification-widget')!;
    const track = document.querySelector('.drag-control')!;
    const handle = document.querySelector('.drag-thumb')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 40, y: 180, width: 320, height: 44 }],
      [track, { x: 40, y: 180, width: 320, height: 44 }],
      [handle, { x: 40, y: 180, width: 44, height: 44 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    await expect(discoverSliderChallenge()).resolves.toEqual({
      state: 'activatable',
      activator: { provider: 'generic', rect: { x: 40, y: 180, width: 44, height: 44 }, explicit: false },
    });
  });

  it('does not confuse a slider progress indicator with the overlapping handle', async () => {
    document.body.innerHTML = '<div class="verification-widget"><div class="slide-control">Slide to verify<div class="slide-indicator"></div><div class="slider"></div></div></div>';
    const root = document.querySelector('.verification-widget')!;
    const track = document.querySelector('.slide-control')!;
    const indicator = document.querySelector('.slide-indicator')!;
    const handle = document.querySelector('.slider')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 40, y: 180, width: 320, height: 44 }],
      [track, { x: 40, y: 180, width: 320, height: 44 }],
      [indicator, { x: 40, y: 180, width: 40, height: 40 }],
      [handle, { x: 41, y: 181, width: 40, height: 38 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    await expect(discoverSliderChallenge()).resolves.toEqual({
      state: 'activatable',
      activator: { provider: 'generic', rect: { x: 41, y: 181, width: 40, height: 38 }, explicit: false },
    });
  });

  it('does not treat a navigation button containing only the CAPTCHA noun as an activator', async () => {
    document.body.innerHTML = '<nav><button class="captcha-menu-button">Captcha</button></nav>';
    const button = document.querySelector('button')!;
    button.getBoundingClientRect = () => ({ x: 20, y: 10, left: 20, top: 10, right: 170, bottom: 50, width: 150, height: 40, toJSON: () => ({}) });

    await expect(discoverSliderChallenge()).resolves.toEqual({ state: 'not-found' });
  });

  it('requires complete activation words in ordinary button labels', async () => {
    document.body.innerHTML = '<button>Dragon Q8B</button>';
    const button = document.querySelector('button')!;
    button.getBoundingClientRect = () => ({ x: 20, y: 10, left: 20, top: 10, right: 200, bottom: 50, width: 180, height: 40, toJSON: () => ({}) });

    await expect(discoverSliderChallenge()).resolves.toEqual({ state: 'not-found' });
    expect(visibleSliderInteractionTarget()).toBeUndefined();
  });

  it.each(['Dragon Q8B', '拖动验证教程'])('keeps search controls available when history contains %s', async (history) => {
    document.body.innerHTML = `<header class="bili-header__bar"><div class="center-search__bar"><form id="nav-searchform"><input class="nav-search-input"><div class="nav-search-btn"></div></form><div class="search-panel">${history}</div></div></header>`;
    const header = document.querySelector('header')!;
    const search = document.querySelector('.center-search__bar')!;
    const form = document.querySelector('form')!;
    const button = document.querySelector('.nav-search-btn')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [header, { x: 0, y: 0, width: 1380, height: 64 }],
      [search, { x: 528, y: 14, width: 328, height: 320 }],
      [form, { x: 528, y: 14, width: 328, height: 40 }],
      [button, { x: 816, y: 18, width: 32, height: 32 }],
    ]);
    for (const [element, rect] of rects) element.getBoundingClientRect = () => ({
      ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}),
    });

    await expect(discoverSliderChallenge()).resolves.toEqual({ state: 'not-found' });
    expect(visibleSliderInteractionTarget()).toBeUndefined();
  });

  it('waits for a collapsed slider control to leave its loading state', async () => {
    document.body.innerHTML = '<div class="geetest_captcha geetest_wait"><div class="geetest_holder"><div class="geetest_btn_click">Click to verify</div></div></div>';
    const root = document.querySelector('.geetest_captcha')!;
    const activator = document.querySelector('.geetest_btn_click')!;
    activator.getBoundingClientRect = () => ({ x: 40, y: 60, left: 40, top: 60, right: 300, bottom: 110, width: 260, height: 50, toJSON: () => ({}) });

    await expect(discoverSliderChallenge()).resolves.toEqual({ state: 'not-found' });

    root.classList.replace('geetest_wait', 'geetest_nextReady');
    await expect(discoverSliderChallenge()).resolves.toEqual({
      state: 'activatable',
      activator: { provider: 'geetest-v4', rect: { x: 40, y: 60, width: 260, height: 50 }, explicit: false },
    });
  });

  it('does not borrow page-level slider text for an unrelated dropdown handle', async () => {
    document.body.innerHTML = '<main>Slider verification demo<nav><a class="drop-handle">Products</a></nav></main>';
    const main = document.querySelector('main')!;
    const nav = document.querySelector('nav')!;
    const handle = document.querySelector('.drop-handle')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [main, { x: 0, y: 0, width: 1200, height: 600 }],
      [nav, { x: 0, y: 0, width: 1200, height: 64 }],
      [handle, { x: 100, y: 0, width: 76, height: 64 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    await expect(discoverSliderChallenge()).resolves.toEqual({ state: 'not-found' });
  });

  it('treats nested activator layers as one interaction target', async () => {
    document.body.innerHTML = '<div class="verification-button">Click to verify<div class="verification-radar"><div class="verification-radar-tip">Click to verify</div></div><div class="verification-success-radar-tip"></div></div>';
    const outer = document.querySelector('.verification-button')!;
    const radar = document.querySelector('.verification-radar')!;
    const tip = document.querySelector('.verification-radar-tip')!;
    const success = document.querySelector('.verification-success-radar-tip')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [outer, { x: 40, y: 60, width: 300, height: 44 }],
      [radar, { x: 40, y: 60, width: 300, height: 44 }],
      [tip, { x: 41, y: 61, width: 298, height: 42 }],
      [success, { x: 180, y: 61, width: 159, height: 42 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    await expect(discoverSliderChallenge()).resolves.toEqual({
      state: 'activatable',
      activator: { provider: 'generic', rect: { x: 40, y: 60, width: 300, height: 44 }, explicit: false },
    });
  });

  it('does not confuse an ordinary toolbar thumbnail with a slider handle', async () => {
    document.body.innerHTML = '<div class="gallery"><img><div class="toolbar"><button class="thumbnail"></button></div></div>';
    const root = document.querySelector('.gallery')!;
    const image = document.querySelector('img')!;
    const toolbar = document.querySelector('.toolbar')!;
    const thumbnail = document.querySelector('.thumbnail')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 20, y: 20, width: 320, height: 220 }],
      [image, { x: 20, y: 20, width: 320, height: 160 }],
      [toolbar, { x: 20, y: 190, width: 320, height: 44 }],
      [thumbnail, { x: 20, y: 190, width: 44, height: 44 }],
    ]);
    for (const element of rects.keys()) element.getBoundingClientRect = () => {
      const rect = rects.get(element)!;
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    await expect(discoverSliderChallenge()).resolves.toEqual({ state: 'not-found' });
  });

  it('refuses a generic image and slider bar when no puzzle piece or verification widget exists', async () => {
    document.body.innerHTML = '<div class="media-player"><img class="cover-image"><div class="slider-bar"><button class="slider-thumb"></button></div></div>';
    const root = document.querySelector('.media-player')!;
    const image = document.querySelector('.cover-image')!;
    const track = document.querySelector('.slider-bar')!;
    const handle = document.querySelector('.slider-thumb')!;
    const rects = new Map<Element, { x: number; y: number; width: number; height: number }>([
      [root, { x: 20, y: 20, width: 320, height: 220 }],
      [image, { x: 20, y: 20, width: 320, height: 160 }],
      [track, { x: 20, y: 190, width: 320, height: 40 }],
      [handle, { x: 20, y: 190, width: 40, height: 40 }],
    ]);
    for (const [element, rect] of rects) element.getBoundingClientRect = () => ({
      ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}),
    });

    await expect(discoverSliderChallenge()).resolves.toEqual({ state: 'not-found' });
    expect(visibleSliderInteractionTarget()).toBeUndefined();
  });

  it('ignores submit controls and carousel slide buttons without verification wording', async () => {
    document.body.innerHTML = '<form><button type="submit">立即验证</button><button type="button" class="slide-button">Next slide</button></form>';
    for (const button of document.querySelectorAll('button')) {
      button.getBoundingClientRect = () => ({ x: 20, y: 10, left: 20, top: 10, right: 200, bottom: 50, width: 180, height: 40, toJSON: () => ({}) });
    }

    await expect(discoverSliderChallenge()).resolves.toEqual({ state: 'not-found' });
    expect(visibleSliderInteractionTarget()).toBeUndefined();
  });

  it('strips outer drop shadows from 2x retina GeeTest slice masks and preserves revision during horizontal drag', async () => {
    document.body.innerHTML = '<div class="geetest_panel"><canvas class="geetest_canvas_bg"></canvas><canvas class="geetest_canvas_slice"></canvas><div class="geetest_slider"><button class="geetest_slider_button"></button></div></div>';
    const root = document.querySelector('.geetest_panel')!;
    const bg = document.querySelector<HTMLCanvasElement>('.geetest_canvas_bg')!;
    const slice = document.querySelector<HTMLCanvasElement>('.geetest_canvas_slice')!;
    const track = document.querySelector('.geetest_slider')!;
    const handle = document.querySelector('.geetest_slider_button')!;
    bg.width = 520;
    bg.height = 220;
    slice.width = 520;
    slice.height = 220;
    const pixels = new Uint8ClampedArray(slice.width * slice.height * 4);
    for (let y = 48; y < 192; y += 1) for (let x = 12; x < 156; x += 1) {
      const index = (y * slice.width + x) * 4;
      const inSolidPiece = x >= 20 && x < 150 && y >= 56 && y < 186;
      pixels[index] = 140;
      pixels[index + 1] = 150;
      pixels[index + 2] = 160;
      pixels[index + 3] = inSolidPiece ? 255 : 64;
    }
    Object.defineProperty(bg, 'toDataURL', { value: () => 'data:image/png;base64,GAP' });
    Object.defineProperty(slice, 'getContext', { value: () => ({ getImageData: () => ({ width: slice.width, height: slice.height, data: pixels }) }) });
    let sliceX = 30;
    let handleX = 30;
    const rects = new Map<Element, () => { x: number; y: number; width: number; height: number }>([
      [root, () => ({ x: 30, y: 20, width: 260, height: 160 })],
      [bg, () => ({ x: 30, y: 20, width: 260, height: 110 })],
      [slice, () => ({ x: sliceX, y: 20, width: 260, height: 110 })],
      [track, () => ({ x: 30, y: 140, width: 260, height: 40 })],
      [handle, () => ({ x: handleX, y: 138, width: 44, height: 44 })],
    ]);
    for (const [element, getRect] of rects) element.getBoundingClientRect = () => {
      const rect = getRect();
      return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) };
    };

    const initial = await discoverSliderChallenge();
    expect(initial).toMatchObject({
      state: 'ready',
      challenge: {
        provider: 'geetest',
        pieceMask: { offsetX: 10, offsetY: 28, width: 65, height: 65, alphaWidth: 130, alphaHeight: 130 },
      },
    });
    if (initial.state !== 'ready') throw new Error('Expected ready challenge');

    sliceX = 160;
    handleX = 160;
    const dragged = await discoverSliderChallenge();
    expect(dragged).toMatchObject({
      state: 'ready',
      challenge: {
        revision: initial.challenge.revision,
        pieceMask: { offsetX: 140, offsetY: 28, width: 65, height: 65 },
      },
    });
  });
});

describe('sliderActivationAllowed', () => {
  const activatable = (provider: 'aliyun' | 'yidun' | 'generic', explicit?: boolean) => ({ state: 'activatable' as const, activator: { provider, rect: { x: 0, y: 0, width: 260, height: 50 }, ...(explicit === undefined ? {} : { explicit }) } });

  it('always allows an expanded challenge', () => {
    const ready = { state: 'ready', challenge: { revision: 'r' } } as unknown as Parameters<typeof sliderActivationAllowed>[0];
    expect(sliderActivationAllowed(ready, 'known', false)).toBe(true);
    expect(sliderActivationAllowed(ready, 'never', false)).toBe(true);
    expect(sliderActivationAllowed(ready, 'known', true)).toBe(true);
  });

  it('blocks every activator click for the never policy or a remembered site', () => {
    expect(sliderActivationAllowed(activatable('aliyun'), 'never', false)).toBe(false);
    expect(sliderActivationAllowed(activatable('aliyun'), 'all', true)).toBe(false);
  });

  it('allows known widgets and explicit markers under the default policy', () => {
    expect(sliderActivationAllowed(activatable('generic'), 'known', false)).toBe(false);
    expect(sliderActivationAllowed(activatable('generic', true), 'known', false)).toBe(true);
    expect(sliderActivationAllowed(activatable('aliyun'), 'known', false)).toBe(true);
    expect(sliderActivationAllowed(activatable('yidun'), 'known', false)).toBe(true);
    expect(sliderActivationAllowed(activatable('generic'), 'all', false)).toBe(true);
  });
});
