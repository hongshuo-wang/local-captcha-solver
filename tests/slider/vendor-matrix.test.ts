import { afterEach, describe, expect, it, vi } from 'vitest';

import { discoverSliderChallenge, sliderOutcomeText } from '../../src/slider/challenge-discovery';
import { createSliderSolver } from '../../src/slider/slider-solver';
import type { PixelImage } from '../../src/slider/gap-locator';
import { bindingScope } from '../../src/platform/binding-store';
import { resolveSliderBinding } from '../../src/content/binding-targets';

/**
 * Vendor matrix: the real DOM discovery feeds the real solver for every widget layout the product
 * claims to handle. Unit tests cover each half; this file covers the seam between them, where a
 * resizing control, a sibling handle, or an oversized drag bar used to stall a run.
 *
 * It runs headless in this suite, so a slider change is verified without a browser or a person.
 */

interface Rect { x: number; y: number; width: number; height: number }

function stubRect(element: Element, rect: Rect): void {
  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height, toJSON: () => ({}) }),
  });
}

/** Paints a synthetic puzzle background: a darkened, outlined notch at `gap`. */
function paintBackground(pixels: Uint8ClampedArray, stride: number, origin: { x: number; y: number }, gap: Rect, withGap: boolean): void {
  for (let y = 0; y < stride; y += 1) for (let x = 0; x < pixels.length / 4 / stride; x += 1) {
    const index = (y * stride + x) * 4;
    const shade = 150 + Math.round(16 * Math.sin(x / 21) + 10 * Math.cos(y / 17));
    pixels[index] = shade;
    pixels[index + 1] = Math.min(255, shade + 7);
    pixels[index + 2] = Math.max(0, shade - 5);
    pixels[index + 3] = 255;
  }
  if (!withGap) return;
  const left = gap.x - origin.x;
  const top = gap.y - origin.y;
  for (let y = 0; y < gap.height; y += 1) for (let x = 0; x < gap.width; x += 1) {
    const index = ((top + y) * stride + left + x) * 4;
    const border = x < 2 || y < 2 || x >= gap.width - 2 || y >= gap.height - 2;
    const value = border ? 20 : Math.round(pixels[index]! * .45);
    pixels[index] = value;
    pixels[index + 1] = value;
    pixels[index + 2] = value;
  }
}

interface VendorSpec {
  name: string;
  /** The widget markup a site actually ships. */
  markup: string;
  roles: { image: string; track: string; handle: string; slice?: string; reference?: string };
  rects: { image: Rect; track: Rect; handle: Rect; slice?: Rect; reference?: Rect };
  /** Selectors the manual binding flow would store. Absent when automatic discovery is expected. */
  binding?: { image: string; handle: string; track: string };
  gap: Rect;
  /** Where the puzzle piece starts, in page coordinates. */
  pieceStart: Rect;
  verdict: 'text' | 'close';
  autoDiscoverable: boolean;
}

const VENDORS: VendorSpec[] = [
  {
    name: 'GeeTest v3 (canvas layers + full-background reference)',
    markup: '<div class="geetest_panel"><canvas class="geetest_canvas_fullbg"></canvas><canvas class="geetest_canvas_bg"></canvas><canvas class="geetest_canvas_slice"></canvas><div class="geetest_slider"><button class="geetest_slider_button"></button></div></div>',
    roles: { image: '.geetest_canvas_bg', track: '.geetest_slider', handle: '.geetest_slider_button', slice: '.geetest_canvas_slice', reference: '.geetest_canvas_fullbg' },
    rects: {
      image: { x: 20, y: 20, width: 300, height: 170 },
      slice: { x: 20, y: 20, width: 300, height: 170 },
      reference: { x: 20, y: 20, width: 300, height: 170 },
      track: { x: 20, y: 200, width: 300, height: 44 },
      handle: { x: 22, y: 202, width: 40, height: 40 },
    },
    gap: { x: 166, y: 52, width: 40, height: 40 },
    pieceStart: { x: 30, y: 52, width: 40, height: 40 },
    verdict: 'text',
    autoDiscoverable: true,
  },
  {
    name: 'GeeTest v4 (bound, wide control, piece layer inside the image)',
    markup: '<div class="geetest_panel"><canvas class="geetest_canvas_fullbg"></canvas><canvas class="geetest_canvas_bg"></canvas><canvas class="geetest_canvas_slice"></canvas><div class="geetest_track"><div class="geetest_btn"></div></div></div>',
    roles: { image: '.geetest_canvas_bg', track: '.geetest_track', handle: '.geetest_btn', slice: '.geetest_canvas_slice', reference: '.geetest_canvas_fullbg' },
    rects: {
      image: { x: 20, y: 20, width: 300, height: 170 },
      slice: { x: 30, y: 20, width: 290, height: 170 },
      reference: { x: 20, y: 20, width: 300, height: 170 },
      track: { x: 20, y: 200, width: 300, height: 48 },
      handle: { x: 22, y: 204, width: 82, height: 40 },
    },
    binding: { image: '.geetest_canvas_bg', handle: '.geetest_btn', track: '.geetest_track' },
    gap: { x: 140, y: 60, width: 44, height: 44 },
    pieceStart: { x: 30, y: 60, width: 44, height: 44 },
    verdict: 'text',
    autoDiscoverable: true,
  },
  {
    name: 'Tencent-style (bound, control beside its track, no piece layer)',
    markup: '<div class="tcaptcha-transform captcha-box"><div id="slideBg" class="bg-img"></div><div id="tcOperation" class="operation"><div id="tcaptcha_drag_thumb" class="slider-thumb"></div></div></div>',
    roles: { image: '#slideBg', track: '#tcOperation', handle: '#tcaptcha_drag_thumb' },
    rects: {
      image: { x: 20, y: 20, width: 320, height: 180 },
      track: { x: 20, y: 210, width: 320, height: 44 },
      handle: { x: 22, y: 210, width: 46, height: 44 },
    },
    binding: { image: '#slideBg', handle: '#tcaptcha_drag_thumb', track: '#tcOperation' },
    gap: { x: 172, y: 70, width: 46, height: 46 },
    pieceStart: { x: 34, y: 70, width: 46, height: 46 },
    verdict: 'close',
    autoDiscoverable: false,
  },
  {
    name: 'AJ-Captcha style (bound, oversized drag bar, no piece layer)',
    markup: '<div class="captcha-verify-box"><div class="verify-img-panel"><img class="verify-img" alt=""></div><div class="verify-bar-area"><div class="verify-move-block"></div></div></div>',
    roles: { image: '.verify-img', track: '.verify-bar-area', handle: '.verify-move-block' },
    rects: {
      image: { x: 20, y: 20, width: 320, height: 180 },
      track: { x: 20, y: 212, width: 320, height: 48 },
      handle: { x: 22, y: 214, width: 120, height: 44 },
    },
    binding: { image: '.verify-img', handle: '.verify-move-block', track: '.verify-bar-area' },
    gap: { x: 128, y: 64, width: 46, height: 46 },
    pieceStart: { x: 22, y: 64, width: 46, height: 46 },
    verdict: 'text',
    autoDiscoverable: false,
  },
];

const VIEWPORT = { width: 1024, height: 768 };

interface Fixture {
  root: HTMLElement;
  elements: Map<Element, Rect>;
  image: Element;
  slice?: HTMLCanvasElement;
  cleanBackground: PixelImage;
  cleanReference: PixelImage;
  screenshot: PixelImage;
  binding?: { kind: 'slider'; scope: string; image: string; handle: string; track: string };
}

function buildFixture(spec: VendorSpec): Fixture {
  document.body.replaceChildren(document.createRange().createContextualFragment(spec.markup));
  const root = document.body.firstElementChild as HTMLElement;
  const pick = (selector: string): Element => {
    const element = root.querySelector(selector);
    if (element === null) throw new Error(`${spec.name}: missing ${selector}`);
    return element;
  };
  const image = pick(spec.roles.image);
  const elements = new Map<Element, Rect>([
    [image, spec.rects.image],
    [pick(spec.roles.track), spec.rects.track],
    [pick(spec.roles.handle), spec.rects.handle],
  ]);
  if (spec.roles.slice !== undefined && spec.rects.slice !== undefined) elements.set(pick(spec.roles.slice), spec.rects.slice);
  if (spec.roles.reference !== undefined && spec.rects.reference !== undefined) elements.set(pick(spec.roles.reference), spec.rects.reference);
  const render = () => { for (const [element, rect] of elements) stubRect(element, rect); };
  render();

  const cleanBackground: PixelImage = { width: spec.rects.image.width, height: spec.rects.image.height, data: new Uint8ClampedArray(spec.rects.image.width * spec.rects.image.height * 4) };
  paintBackground(cleanBackground.data, cleanBackground.width, spec.rects.image, spec.gap, true);
  const cleanReference: PixelImage = { width: cleanBackground.width, height: cleanBackground.height, data: new Uint8ClampedArray(cleanBackground.data.length) };
  paintBackground(cleanReference.data, cleanReference.width, spec.rects.image, spec.gap, false);
  const screenshot: PixelImage = { width: VIEWPORT.width, height: VIEWPORT.height, data: new Uint8ClampedArray(VIEWPORT.width * VIEWPORT.height * 4) };
  paintBackground(screenshot.data, screenshot.width, spec.rects.image, spec.gap, true);

  const slice = spec.roles.slice === undefined ? undefined : pick(spec.roles.slice) as HTMLCanvasElement;
  if (slice !== undefined && spec.rects.slice !== undefined) {
    const width = spec.rects.image.width;
    const height = spec.rects.image.height;
    const data = new Uint8ClampedArray(width * height * 4);
    const sliceRect = spec.rects.slice;
    const left = spec.pieceStart.x - sliceRect.x;
    const top = spec.pieceStart.y - sliceRect.y;
    for (let y = 0; y < spec.pieceStart.height; y += 1) for (let x = 0; x < spec.pieceStart.width; x += 1) {
      const index = ((top + y) * width + left + x) * 4;
      data[index] = 205;
      data[index + 1] = 205;
      data[index + 2] = 205;
      data[index + 3] = 255;
    }
    Object.defineProperty(slice, 'width', { configurable: true, value: width });
    Object.defineProperty(slice, 'height', { configurable: true, value: height });
    Object.defineProperty(slice, 'getContext', { configurable: true, value: () => ({ getImageData: () => ({ width, height, data }) }) });
  }
  for (const [selector, url] of [[spec.roles.image, 'data:image/png;base64,SLIDERBG'], [spec.roles.reference, 'data:image/png;base64,SLIDERREF']] as const) {
    if (selector === undefined) continue;
    const element = pick(selector);
    if (!(element instanceof HTMLCanvasElement)) continue;
    Object.defineProperty(element, 'width', { configurable: true, value: spec.rects.image.width });
    Object.defineProperty(element, 'height', { configurable: true, value: spec.rects.image.height });
    Object.defineProperty(element, 'toDataURL', { configurable: true, value: () => url });
  }

  return {
    root,
    elements,
    image,
    ...(slice === undefined ? {} : { slice }),
    cleanBackground,
    cleanReference,
    screenshot,
    ...(spec.binding === undefined ? {} : { binding: { kind: 'slider' as const, scope: bindingScope(location.href), ...spec.binding } }),
  };
}

interface Drag {
  startAt: number;
  releasedAt: number;
  handleOffsetX: number;
  travel: number;
}

async function runVendor(spec: VendorSpec): Promise<{ state: string; reason?: string; drag: Drag; diagnostic: { actualHandleX?: number; endX?: number; handleWidth?: number } }> {
  const fixture = buildFixture(spec);
  const bound = fixture.binding === undefined ? undefined : resolveSliderBinding(fixture.binding);
  if (fixture.binding !== undefined && bound === undefined) throw new Error(`${spec.name}: the binding did not resolve`);
  const handleElement = bound?.handle ?? document.querySelector(spec.roles.handle)!;
  const rectOf = (element: Element): Rect => fixture.elements.get(element)!;

  const verdict = document.createElement('div');
  verdict.className = 'captcha-result';
  fixture.root.append(verdict);
  stubRect(verdict, { x: spec.gap.x, y: spec.gap.y, width: 40, height: 20 });

  // A widget accepts a drag that brings the piece within its own tolerance of the gap.
  const reachedGap = (): boolean => Math.abs((rectOf(handleElement).x - spec.rects.handle.x) - (spec.gap.x - spec.pieceStart.x)) <= 25;
  const observe = async (): Promise<'success' | 'failure' | 'pending' | 'absent' | 'uncertain'> => {
    const discovery = await discoverSliderChallenge(document, bound);
    if (discovery.state === 'not-found') return 'absent';
    if (discovery.state !== 'ready') return 'uncertain';
    if (!reachedGap()) return 'pending';
    if (spec.verdict === 'close') { document.body.replaceChildren(); return 'absent'; }
    verdict.textContent = '验证成功';
    return 'success';
  };

  let pressed = false;
  let pressAt = { x: 0, y: 0 };
  let handleAtPress = 0;
  let releasedAt = 0;
  const solver = createSliderSolver({
    settings: { isSliderEnabled: vi.fn(async () => true), sliderActivationForPage: vi.fn(async () => ({ policy: 'all' as const, blocked: false })) },
    permissions: { contains: vi.fn(async () => true) },
    tabs: {
      sendMessage: async (_tabId, message) => {
        const type = (message as { type?: string }).type;
        if (type === 'captcha:slider-discover') {
          const discovery = await discoverSliderChallenge(document, bound);
          return discovery.state === 'ready' ? { ...discovery, recentUserInput: false, pageVisible: true, pageFocused: true } : discovery;
        }
        if (type === 'captcha:slider-outcome') return { outcome: await observe(), text: sliderOutcomeText(document, bound) };
        if (type === 'captcha:slider-user-active') return { active: false };
        if (type === 'captcha:slider-automation-press') return { armed: true };
        return undefined;
      },
    },
    debugger: {
      attach: async () => undefined,
      detach: async () => undefined,
      sendCommand: async (_target, method, params) => {
        if (method === 'Page.captureScreenshot') return { data: 'SCREENSHOT' };
        if (method !== 'Input.dispatchMouseEvent') return undefined;
        const event = params as { type?: string; x?: number; y?: number };
        const x = event.x ?? 0;
        if (event.type === 'mousePressed') {
          pressed = true;
          pressAt = { x, y: event.y ?? 0 };
          handleAtPress = rectOf(handleElement).x;
        }
        // The widget follows the pointer: the control and its piece layer travel with the drag delta.
        if (event.type === 'mouseMoved' && pressed) {
          const delta = handleAtPress + (x - pressAt.x) - rectOf(handleElement).x;
          if (Math.abs(delta) > .01) {
            for (const element of [handleElement, fixture.slice]) {
              const rect = element === undefined ? undefined : fixture.elements.get(element);
              if (rect !== undefined) fixture.elements.set(element!, { ...rect, x: rect.x + delta });
            }
            for (const [element, rect] of fixture.elements) stubRect(element, rect);
          }
        }
        if (event.type === 'mouseReleased') { pressed = false; releasedAt = x; }
        return undefined;
      },
    },
    // A real screenshot is viewport-sized; the clean background is the widget's own image.
    decodeImage: async (dataUrl) => dataUrl === 'data:image/png;base64,SLIDERREF' ? fixture.cleanReference
      : dataUrl === 'data:image/png;base64,SLIDERBG' ? fixture.cleanBackground
        : fixture.screenshot,
    delay: async () => undefined,
    random: () => .5,
  });

  const initialHandle = rectOf(handleElement);
  const startAt = initialHandle.x + initialHandle.width / 2;
  const result = await solver.solve({ id: 1, url: location.href }, 'manual');
  const handleOffsetX = rectOf(handleElement).x - spec.rects.image.x;
  return {
    state: result.state,
    ...('reason' in result && result.reason !== undefined ? { reason: result.reason } : {}),
    drag: { startAt, releasedAt, handleOffsetX, travel: rectOf(handleElement).x - spec.rects.handle.x },
    diagnostic: (result.diagnostic ?? {}) as { actualHandleX?: number; endX?: number; handleWidth?: number },
  };
}

afterEach(() => { document.body.replaceChildren(); });

describe('vendor slider matrix', () => {
  for (const spec of VENDORS) {
    it(`releases ${spec.name} exactly where it planned to`, async () => {
      const { drag, diagnostic } = await runVendor(spec);
      expect(drag.releasedAt).toBeGreaterThan(drag.startAt);
      // The control ends where the plan put it: no hover, sibling or oversize drift between them.
      if (diagnostic.actualHandleX === undefined || diagnostic.endX === undefined) return;
      expect(Math.abs(diagnostic.actualHandleX - (diagnostic.endX - (diagnostic.handleWidth ?? 0) / 2))).toBeLessThanOrEqual(1);
    });
  }

  // Reference-difference vendors expose the exact gap, so the drag has to land on it, not near it.
  for (const spec of VENDORS.filter((entry) => entry.roles.slice !== undefined)) {
    it(`lands ${spec.name} on the exact gap`, async () => {
      const { drag } = await runVendor(spec);
      expect(Math.abs(drag.travel - (spec.gap.x - spec.pieceStart.x))).toBeLessThanOrEqual(4);
    });
  }

  for (const spec of VENDORS.filter((entry) => entry.verdict === 'text')) {
    it(`confirms ${spec.name}`, async () => {
      expect(await runVendor(spec)).toMatchObject({ state: 'success' });
    });
  }

  it('reports a widget that closes on success as unconfirmed rather than failed', async () => {
    const spec = VENDORS.find((entry) => entry.verdict === 'close')!;
    expect(await runVendor(spec)).toMatchObject({ state: 'uncertain' });
  });

  it('discovers only the widgets whose structure is recognizable before a binding exists', async () => {
    for (const spec of VENDORS) {
      buildFixture(spec);
      const discovery = await discoverSliderChallenge();
      expect([spec.name, discovery.state === 'ready']).toEqual([spec.name, spec.autoDiscoverable]);
    }
  });
});
