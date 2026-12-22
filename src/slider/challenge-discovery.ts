import type { SliderProvider } from './types';
import type { SliderBindingElements } from '../content/binding-targets';

export interface SliderRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SliderChallengeSnapshot {
  revision: string;
  provider: SliderProvider;
  challenge: SliderRect;
  image: SliderRect;
  backgroundDataUrl?: string;
  referenceBackgroundDataUrl?: string;
  piece?: SliderRect;
  pieceMask?: SliderPieceMask;
  track: SliderRect;
  handle: SliderRect;
  viewport: { width: number; height: number; devicePixelRatio: number };
}

export interface SliderPieceMask {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  alphaWidth: number;
  alphaHeight: number;
  alpha: number[];
  luminance: number[];
}

export interface SliderActivatorSnapshot {
  provider: SliderProvider;
  rect: SliderRect;
  explicit?: boolean;
}

export type SliderChallengeDiscovery =
  | { state: 'ready'; challenge: SliderChallengeSnapshot }
  | { state: 'activatable'; activator: SliderActivatorSnapshot }
  | { state: 'not-found' | 'ambiguous' | 'unsupported' };

export function sliderActivationAllowed(discovery: SliderChallengeDiscovery, policy: 'known' | 'all' | 'never', blocked: boolean): boolean {
  if (discovery.state !== 'activatable') return true;
  if (blocked || policy === 'never') return false;
  if (policy === 'all') return true;
  return discovery.activator.explicit === true || discovery.activator.provider !== 'generic';
}

export function sliderDiscoveryKey(discovery: SliderChallengeDiscovery): string | undefined {
  if (discovery.state === 'ready') return `ready|${discovery.challenge.revision}`;
  if (discovery.state !== 'activatable') return undefined;
  return `activatable|${discovery.activator.provider}|${rounded(discovery.activator.rect)}`;
}

const HANDLE_HINT_SELECTORS = [
  '[data-slider-handle]',
  '[role="slider"]',
  '[draggable="true"]',
  '[id*="slider"]',
  '[id*="slide"]',
  '[id*="drag"]',
  '[id*="handle"]',
  '[id*="thumb"]',
  '[class*="slider"]',
  '[class*="slide"]',
  '[class*="drag"]',
  '[class*="handle"]',
  '[class*="thumb"]',
  '[class*="move-block"]',
  '[class*="move-btn"]',
  '[class*="geetest_btn"]',
];

const TRACK_HINT_SELECTORS = [
  '[data-slider-track]',
  '[id*="slider"]',
  '[id*="sliding"]',
  '[id*="slide"]',
  '[id*="drag"]',
  '[id*="tcOperation"]',
  '[class*="track"]',
  '[class*="rail"]',
  '[class*="control"]',
  '[class*="bar"]',
  '[class*="slider"]',
  '[class*="slide"]',
  '[class*="drag"]',
];

const IMAGE_HINT_SELECTORS = [
  '[data-slider-image]',
  'canvas',
  'img',
  '[id*="slideBg"]',
  '[class*="background"]',
  '[class*="bg"]',
  '[class*="image"]',
  '[class*="picture"]',
  '[class*="img-panel"]',
  '[class*="img-div"]',
];

const PIECE_HINT_SELECTORS = [
  '[data-slider-piece]',
  '[id*="piece"]',
  '[id*="jigsaw"]',
  '[id*="slice"]',
  '[id*="puzzle"]',
  '[id*="slideBlock"]',
  '[class*="piece"]',
  '[class*="jigsaw"]',
  '[class*="slice"]',
  '[class*="puzzle"]',
  '[class*="sub-block"]',
  '[class*="fg-item"]',
  'canvas[id*="gap"]',
  'canvas[class*="gap"]',
  '[id*="img_slide"]',
  '[class*="image__slide"]',
];

const ACTIVATOR_CANDIDATE_SELECTORS = [
  '[data-slider-activator]',
  'button',
  '[role="button"]',
  '[class*="button"]',
  '[class*="btn"]',
  '[class*="trigger"]',
  '[class*="radar"]',
];

const TRACK_CONTROL_SELECTOR = 'button, [role="button"], [draggable="true"], [class*="button"], [class*="btn"], [class*="handle"], [class*="thumb"], [class*="move-block"]';
const HANDLE_SEMANTIC_PATTERN = /(^|[-_\s])(slider|slide|drag|handle|thumb|move[-_]?block|move[-_]?btn)([-_\s]|$)|geetest_btn|tc-slider/i;
const HANDLE_CONTROL_PATTERN = /(^|[-_\s])(handle|thumb|button|btn|block)([-_\s]|$)/i;
const NON_HANDLE_LAYER_PATTERN = /(^|[-_\s])(indicator|progress|fill|track|rail)([-_\s]|$)/i;
const TRACK_SEMANTIC_PATTERN = /(^|[-_\s])(track|rail|control|bar|slider|sliding|slide|drag)([-_\s]|$)|tcOperation/i;
const PIECE_SEMANTIC_PATTERN = /(^|[-_\s])(piece|jigsaw|slice|puzzle|gap|sub[-_]?block|fg[-_]?item)([-_\s]|$)|img[-_]+slide|image[-_]+slide|slideBlock/i;
const PUZZLE_WIDGET_PATTERN = /(^|[^a-z0-9])(captcha|verify|verification|puzzle|jigsaw|slice|yidun|tcaptcha|tianai|shumei)(?=$|[^a-z0-9])|验证|校验|拼图/i;
const ACTIVATION_ACTION_PATTERN = /(^|[^a-z0-9])(verify|verification|radar)(?=$|[^a-z0-9])|((slide|drag|swipe)[\s_-]*(to[\s_-]*)?(verify|check))|验证|校验|人机/i;
const INACTIVE_CONTROL_PATTERN = /(^|[-_\s])(success|passed|complete|error|fail|disabled|loading|waiting|wait|verifying|freeze)([-_\s]|$)|成功|完成|失败|禁用/i;

function rectFor(element: Element): SliderRect | undefined {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  if (rect.width < 1 || rect.height < 1 || style.display === 'none' || style.visibility === 'hidden' || (style.opacity !== '' && Number(style.opacity) === 0)) return undefined;
  if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) return undefined;
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}

function containsRect(outer: SliderRect, inner: SliderRect, tolerance = 2): boolean {
  return inner.x >= outer.x - tolerance && inner.y >= outer.y - tolerance &&
    inner.x + inner.width <= outer.x + outer.width + tolerance &&
    inner.y + inner.height <= outer.y + outer.height + tolerance;
}

function handleSized(rect: SliderRect | undefined, bound = false): rect is SliderRect {
  if (rect === undefined) return false;
  // A control the user pointed at is what it is: a wide drag bar and a small round knob are both valid.
  if (bound) return rect.width >= 8 && rect.height >= 8 && rect.width / rect.height >= .15 && rect.width / rect.height <= 8;
  return rect.width >= 18 && rect.width <= 100 && rect.height >= 18 && rect.height <= 100 && rect.width / rect.height >= .45 && rect.width / rect.height <= 2.2;
}

function hintedElements(root: ParentNode, selectors: readonly string[]): Set<Element> {
  return new Set(selectors.flatMap((selector) => [...root.querySelectorAll(selector)]));
}

function semanticValue(element: Element): string {
  return `${element.id} ${element.getAttribute('class') ?? ''} ${element.getAttribute('aria-label') ?? ''}`;
}

function handleHinted(element: Element): boolean {
  if (element.hasAttribute('data-slider-handle') || element.getAttribute('role') === 'slider' || element.getAttribute('draggable') === 'true') return true;
  const value = semanticValue(element);
  return HANDLE_SEMANTIC_PATTERN.test(value) && (!NON_HANDLE_LAYER_PATTERN.test(value) || HANDLE_CONTROL_PATTERN.test(value));
}

function trackHinted(element: Element): boolean {
  return element.hasAttribute('data-slider-track') || TRACK_SEMANTIC_PATTERN.test(semanticValue(element));
}

function handleCandidates(root: ParentNode): Element[] {
  const candidates = new Set([...hintedElements(root, HANDLE_HINT_SELECTORS)].filter(handleHinted));
  for (const track of [...hintedElements(root, TRACK_HINT_SELECTORS)].filter(trackHinted)) {
    for (const control of track.querySelectorAll(TRACK_CONTROL_SELECTOR)) candidates.add(control);
  }
  const sized = [...candidates].filter((element) => handleSized(rectFor(element)));
  return sized.filter((element) => !sized.some((ancestor) => ancestor !== element && ancestor.contains(element)));
}

function challengeRoot(handle: Element): Element | undefined {
  const explicit = handle.closest('[data-slider-captcha]');
  if (explicit !== null) return explicit;
  const handleRect = rectFor(handle);
  if (handleRect === undefined) return undefined;
  let current: Element | null = handle;
  for (let depth = 0; depth < 6 && current !== null && current.tagName !== 'BODY' && current.tagName !== 'HTML'; depth += 1, current = current.parentElement) {
    const hasRelatedImage = [...hintedElements(current, IMAGE_HINT_SELECTORS)].some((element) => {
      const imageRect = rectFor(element);
      if (imageRect === undefined || imageRect.width < 160 || imageRect.height < 80) return false;
      const horizontalOverlap = Math.min(imageRect.x + imageRect.width, handleRect.x + handleRect.width) - Math.max(imageRect.x, handleRect.x);
      const verticalGap = handleRect.y - (imageRect.y + imageRect.height);
      return horizontalOverlap > 0 && imageRect.y + imageRect.height <= handleRect.y + handleRect.height + 16 && verticalGap <= 48;
    });
    if (hasRelatedImage) return current;
  }
  return undefined;
}

function boundingRect(rects: readonly SliderRect[]): SliderRect {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function challengeRectFor(root: Element, image: SliderRect, track: SliderRect, handle: SliderRect): SliderRect {
  const rootRect = rectFor(root);
  return rootRect !== undefined && containsRect(rootRect, image, 8) && containsRect(rootRect, track, 8)
    ? rootRect
    : boundingRect([image, track, handle]);
}

function trackFor(root: Element, handle: Element, handleRect: SliderRect): { element: Element; rect: SliderRect } | undefined {
  const handleCenter = { x: handleRect.x + handleRect.width / 2, y: handleRect.y + handleRect.height / 2 };
  const elements = new Set([...hintedElements(root, TRACK_HINT_SELECTORS)].filter(trackHinted));
  for (let ancestor = handle.parentElement; ancestor !== null && ancestor !== root; ancestor = ancestor.parentElement) {
    if (trackHinted(ancestor)) elements.add(ancestor);
  }
  return [...elements]
    .filter((element) => element !== handle)
    .map((element) => ({ element, rect: rectFor(element) }))
    .filter((entry): entry is { element: Element; rect: SliderRect } => entry.rect !== undefined &&
      entry.rect.width >= Math.max(120, handleRect.width * 3) && entry.rect.height <= Math.max(80, handleRect.height * 2.5) &&
      handleCenter.x >= entry.rect.x - 8 && handleCenter.x <= entry.rect.x + entry.rect.width + 8 &&
      handleCenter.y >= entry.rect.y - 8 && handleCenter.y <= entry.rect.y + entry.rect.height + 8)
    .sort((left, right) => {
      const leftContainment = left.element.contains(handle) ? 0 : 1;
      const rightContainment = right.element.contains(handle) ? 0 : 1;
      if (leftContainment !== rightContainment) return leftContainment - rightContainment;
      const leftCenter = Math.abs(left.rect.y + left.rect.height / 2 - handleCenter.y);
      const rightCenter = Math.abs(right.rect.y + right.rect.height / 2 - handleCenter.y);
      return leftCenter - rightCenter || right.rect.width - left.rect.width;
    })[0];
}

function imageFor(root: Element, trackRect: SliderRect): { element: Element; rect: SliderRect } | undefined {
  return [...hintedElements(root, IMAGE_HINT_SELECTORS)]
    .map((element) => ({ element, rect: rectFor(element) }))
    .filter((entry): entry is { element: Element; rect: SliderRect } => entry.rect !== undefined &&
      entry.rect.width >= 160 && entry.rect.height >= 80 &&
      entry.rect.y + entry.rect.height <= trackRect.y + 8 &&
      trackRect.y - (entry.rect.y + entry.rect.height) <= 48 &&
      entry.rect.width >= trackRect.width * .65)
    .sort((left, right) => {
      const sourcePriority = (element: Element) => {
        if (element.hasAttribute('data-slider-image')) return 4;
        if (element.classList.contains('geetest_canvas_bg')) return 3;
        if (element.classList.contains('geetest_canvas_fullbg') || PIECE_SEMANTIC_PATTERN.test(semanticValue(element))) return 1;
        return element instanceof HTMLCanvasElement || element instanceof HTMLImageElement ? 2 : 1;
      };
      return sourcePriority(right.element) - sourcePriority(left.element) || right.rect.width * right.rect.height - left.rect.width * left.rect.height;
    })[0];
}

interface PieceLayerCandidate {
  element: Element;
  rect: SliderRect;
  rectIsPiece: boolean;
}

function pieceCandidates(root: Element, imageRect: SliderRect): PieceLayerCandidate[] {
  return [...hintedElements(root, PIECE_HINT_SELECTORS)]
    .map((element) => ({ element, rect: rectFor(element) }))
    .filter((entry): entry is { element: Element; rect: SliderRect } => {
      if (entry.rect === undefined || entry.rect.width < 20 || entry.rect.height < 20) return false;
      if (containsRect(imageRect, entry.rect, 8)) return true;
      const verticallyAligned = entry.rect.y >= imageRect.y - 8 && entry.rect.y + entry.rect.height <= imageRect.y + imageRect.height + 8;
      const horizontallyOverlapping = entry.rect.x >= imageRect.x - imageRect.width * .5 && entry.rect.x <= imageRect.x + imageRect.width;
      return verticallyAligned && horizontallyOverlapping && PIECE_SEMANTIC_PATTERN.test(semanticValue(entry.element));
    })
    .map(({ element, rect }) => {
      const explicit = element.hasAttribute('data-slider-piece');
      const semanticPiece = PIECE_SEMANTIC_PATTERN.test(semanticValue(element));
      const rectIsPiece = explicit || (rect.width <= imageRect.width * .45 && (rect.height <= imageRect.height * .7 || (semanticPiece && rect.height <= imageRect.height + 8)));
      const maskLayer = semanticPiece && (element instanceof HTMLCanvasElement || element instanceof HTMLImageElement || rasterSource(element) !== undefined);
      return { element, rect, rectIsPiece, usable: rectIsPiece || maskLayer };
    })
    .filter((entry) => entry.usable)
    .sort((left, right) => Number(right.rectIsPiece) - Number(left.rectIsPiece) || left.rect.width * left.rect.height - right.rect.width * right.rect.height)
    .map(({ element, rect, rectIsPiece }) => ({ element, rect, rectIsPiece }));
}

async function pixelsForPiece(element: Element): Promise<ImageData | undefined> {
  try {
    if (element instanceof HTMLCanvasElement) return element.getContext('2d', { willReadFrequently: true })?.getImageData(0, 0, element.width, element.height);
    const source = rasterSource(element);
    if (source === undefined) return undefined;
    const bitmap = await createImageBitmap(await (await fetch(source)).blob());
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (context === null) return undefined;
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height);
    } finally { bitmap.close(); }
  } catch { return undefined; }
}

function rasterSource(element: Element): string | undefined {
  if (element instanceof HTMLImageElement) return element.currentSrc || element.getAttribute('src') || undefined;
  const direct = getComputedStyle(element).backgroundImage.match(/url\(["']?(.*?)["']?\)/)?.[1];
  if (direct !== undefined) return direct;
  for (const child of element.querySelectorAll('[class*="slice"], [class*="piece"], [class*="jigsaw"], [class*="bg"], [style*="background"], img')) {
    if (child instanceof HTMLImageElement) {
      const src = child.currentSrc || child.getAttribute('src') || undefined;
      if (src !== undefined) return src;
    }
    const bg = getComputedStyle(child).backgroundImage.match(/url\(["']?(.*?)["']?\)/)?.[1];
    if (bg !== undefined) return bg;
  }
  return undefined;
}

async function backgroundDataUrlFor(element: Element): Promise<string | undefined> {
  try {
    if (element instanceof HTMLCanvasElement) return element.toDataURL('image/png');
    const source = rasterSource(element);
    if (source === undefined || source.startsWith('data:')) return source;
    const blob = await (await fetch(source)).blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Invalid image data'));
      reader.onerror = () => reject(reader.error ?? new Error('Image read failed'));
      reader.readAsDataURL(blob);
    });
  } catch { return undefined; }
}

function matchingReferenceBackground(root: Element, image: { element: Element; rect: SliderRect }): Element | undefined {
  const candidate = root.querySelector('.geetest_canvas_fullbg');
  if (candidate === null || candidate === image.element) return undefined;
  if (candidate instanceof HTMLCanvasElement && image.element instanceof HTMLCanvasElement) {
    return candidate.width === image.element.width && candidate.height === image.element.height && candidate.width > 0 && candidate.height > 0
      ? candidate
      : undefined;
  }
  const rect = candidate.getBoundingClientRect();
  const style = getComputedStyle(candidate);
  if (rect.width < 1 || rect.height < 1 || style.display === 'none') return undefined;
  const sameGeometry = Math.abs(rect.left - image.rect.x) <= 2 && Math.abs(rect.top - image.rect.y) <= 2 &&
    Math.abs(rect.width - image.rect.width) <= 2 && Math.abs(rect.height - image.rect.height) <= 2;
  return sameGeometry ? candidate : undefined;
}

async function maskForPiece(piece: { element: Element; rect: SliderRect }, imageRect: SliderRect): Promise<SliderPieceMask | undefined> {
  const pixels = await pixelsForPiece(piece.element);
  if (pixels === undefined) return undefined;
  let hasSolidCore = false;
  for (let index = 3; index < pixels.data.length; index += 4) {
    if (pixels.data[index]! > 128) {
      hasSolidCore = true;
      break;
    }
  }
  const alphaThreshold = hasSolidCore ? 128 : 20;
  let minimumX = pixels.width;
  let minimumY = pixels.height;
  let maximumX = -1;
  let maximumY = -1;
  for (let y = 0; y < pixels.height; y += 1) for (let x = 0; x < pixels.width; x += 1) {
    if (pixels.data[(y * pixels.width + x) * 4 + 3]! <= alphaThreshold) continue;
    minimumX = Math.min(minimumX, x);
    minimumY = Math.min(minimumY, y);
    maximumX = Math.max(maximumX, x);
    maximumY = Math.max(maximumY, y);
  }
  if (maximumX < minimumX || maximumY < minimumY) return undefined;
  const width = maximumX - minimumX + 1;
  const height = maximumY - minimumY + 1;
  const scaleX = piece.rect.width / pixels.width;
  const scaleY = piece.rect.height / pixels.height;
  const cssWidth = width * scaleX;
  const cssHeight = height * scaleY;
  if (width < 20 || height < 20 || cssWidth < 16 || cssHeight < 16 || cssWidth > 140 || cssHeight > 140) return undefined;
  const alpha = new Array<number>(width * height);
  const luminance = new Array<number>(width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const source = ((minimumY + y) * pixels.width + minimumX + x) * 4;
    const rawAlpha = pixels.data[source + 3]!;
    alpha[y * width + x] = rawAlpha <= alphaThreshold ? 0 : rawAlpha;
    luminance[y * width + x] = pixels.data[source]! * .2126 + pixels.data[source + 1]! * .7152 + pixels.data[source + 2]! * .0722;
  }
  return {
    offsetX: piece.rect.x - imageRect.x + minimumX * scaleX,
    offsetY: piece.rect.y - imageRect.y + minimumY * scaleY,
    width: cssWidth,
    height: cssHeight,
    alphaWidth: width,
    alphaHeight: height,
    alpha,
    luminance,
  };
}

function providerFor(root: Element): SliderProvider {
  const value = `${root.id} ${root.className} ${root.getAttribute('data-provider') ?? ''}`.toLowerCase();
  if (value.includes('aliyun')) return 'aliyun';
  if (/(^|\s)(vc-captcha|captcha_verify|captcha-verify)/.test(value) || root.querySelector('[class*="captcha-verify-image"]') !== null) return 'bytedance';
  if (/(^|\s)yidun/.test(value) || root.querySelector('.yidun_slider') !== null) return 'yidun';
  if (!value.includes('geetest')) return 'generic';
  return root.querySelector('.geetest_canvas_bg') === null ? 'geetest-v4' : 'geetest';
}

function rounded(rect: SliderRect): string {
  return [rect.x, rect.y, rect.width, rect.height].map((value) => Math.round(value * 10) / 10).join(':');
}

function imageRevision(element: Element): string {
  if (element instanceof HTMLImageElement) return element.currentSrc || element.src;
  return element.getAttribute('src') ?? getComputedStyle(element).backgroundImage;
}

function fingerprintText(value: string): string {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function fingerprintNumbers(values: readonly number[]): string {
  let hash = 2_166_136_261;
  for (const value of values) {
    hash ^= Math.round(value) & 255;
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function hasPuzzleWidgetEvidence(root: Element, image: { element: Element; rect: SliderRect }, track: Element, handle: Element): boolean {
  if (root.hasAttribute('data-slider-captcha') || image.element.hasAttribute('data-slider-image') || track.hasAttribute('data-slider-track') || handle.hasAttribute('data-slider-handle')) {
    return true;
  }
  if (providerFor(root) !== 'generic') return true;
  const pieces = pieceCandidates(root, image.rect);
  if (pieces.length === 0) return false;
  const widgetSemantics = [root, image.element, track, handle, ...pieces.map((entry) => entry.element)].map(semanticValue).join(' ');
  return PUZZLE_WIDGET_PATTERN.test(widgetSemantics);
}

/**
 * A user-selected slider only has to make sense as a drag: an image to read, a control that sits on a
 * wider track. Vendor layout conventions (image above the track, control size, track height) are
 * guesses that apply to automatic discovery, not to a target the user pointed at by hand.
 */
function boundGeometryValid(handleRect: SliderRect, trackRect: SliderRect, imageRect: SliderRect): boolean {
  if (imageRect.width < 80 || imageRect.height < 40) return false;
  if (trackRect.width <= handleRect.width) return false;
  const center = { x: handleRect.x + handleRect.width / 2, y: handleRect.y + handleRect.height / 2 };
  return center.x >= trackRect.x - handleRect.width && center.x <= trackRect.x + trackRect.width + handleRect.width &&
    center.y >= trackRect.y - handleRect.height && center.y <= trackRect.y + trackRect.height + handleRect.height;
}

async function snapshotForHandle(handle: Element, bound?: SliderBindingElements): Promise<SliderChallengeSnapshot | undefined> {
  const handleRect = rectFor(handle);
  if (!handleSized(handleRect, bound !== undefined)) return undefined;
  let root = bound?.handle.parentElement ?? challengeRoot(handle);
  if (bound) while (root && (!root.contains(bound.image) || !root.contains(bound.track))) root = root.parentElement ?? undefined;
  if (root === undefined) return undefined;
  const boundTrackRect = bound && rectFor(bound.track);
  const track = bound ? boundTrackRect && { element: bound.track, rect: boundTrackRect } : trackFor(root, handle, handleRect);
  if (track === undefined) return undefined;
  const boundImageRect = bound && rectFor(bound.image);
  const image = bound ? imageFor(bound.image, track.rect) ?? (boundImageRect && { element: bound.image, rect: boundImageRect }) : imageFor(root, track.rect);
  if (image === undefined) return undefined;
  const center = { x: handleRect.x + handleRect.width / 2, y: handleRect.y + handleRect.height / 2 };
  if (bound && !boundGeometryValid(handleRect, track.rect, image.rect)) return undefined;
  const challenge = challengeRectFor(root, image.rect, track.rect, handleRect);
  if (bound === undefined && (track.rect.width <= handleRect.width || Math.abs(track.rect.y + track.rect.height / 2 - (handleRect.y + handleRect.height / 2)) > Math.max(track.rect.height, handleRect.height))) return undefined;
  if (bound === undefined && !hasPuzzleWidgetEvidence(root, image, track.element, handle)) return undefined;
  const pieces = pieceCandidates(root, image.rect);
  const provider = providerFor(root);
  const backgroundDataUrl = await backgroundDataUrlFor(image.element);
  const referenceElement = matchingReferenceBackground(root, image);
  const referenceBackgroundDataUrl = referenceElement === undefined ? undefined : await backgroundDataUrlFor(referenceElement);
  let pieceLayer: PieceLayerCandidate | undefined;
  let pieceMask: SliderPieceMask | undefined;
  for (const candidate of pieces) {
    const candidateMask = await maskForPiece(candidate, image.rect);
    if (candidateMask !== undefined) {
      pieceLayer = candidate;
      pieceMask = candidateMask;
      break;
    }
    if (pieceLayer === undefined && candidate.rectIsPiece) pieceLayer = candidate;
  }
  const piece = pieceMask === undefined ? pieceLayer?.rect : {
    x: image.rect.x + pieceMask.offsetX,
    y: image.rect.y + pieceMask.offsetY,
    width: pieceMask.width,
    height: pieceMask.height,
  };
  const backgroundFingerprint = fingerprintText(`${backgroundDataUrl ?? imageRevision(image.element)}|${referenceBackgroundDataUrl ?? ''}`);
  const pieceFingerprint = pieceMask === undefined
    ? piece === undefined ? '' : `${Math.round(piece.width)}:${Math.round(piece.height)}`
    : `${pieceMask.alphaWidth}:${pieceMask.alphaHeight}:${fingerprintNumbers(pieceMask.alpha)}:${fingerprintNumbers(pieceMask.luminance)}`;
  const revision = [provider, backgroundFingerprint, pieceFingerprint].join('|');
  return {
    revision,
    provider,
    challenge,
    image: image.rect,
    ...(backgroundDataUrl === undefined ? {} : { backgroundDataUrl }),
    ...(referenceBackgroundDataUrl === undefined ? {} : { referenceBackgroundDataUrl }),
    ...(piece === undefined ? {} : { piece }),
    ...(pieceMask === undefined ? {} : { pieceMask }),
    track: track.rect,
    handle: handleRect,
    viewport: { width: innerWidth, height: innerHeight, devicePixelRatio },
  };
}

function activationHinted(element: Element): boolean {
  if (element.getAttribute('type')?.toLowerCase() === 'submit') return false;
  if (element.querySelector('input:not([type="hidden"]), textarea, select, [contenteditable]:not([contenteditable="false"])') !== null) return false;
  const signal = `${semanticValue(element)} ${element.getAttribute('title') ?? ''} ${element.textContent ?? ''}`;
  return element.hasAttribute('data-slider-activator') || ACTIVATION_ACTION_PATTERN.test(signal);
}

function activatorFor(element: Element): SliderActivatorSnapshot | undefined {
  const rect = rectFor(element);
  if (rect === undefined || rect.width < 120 || rect.height < 30 || rect.height > 100 || !activationHinted(element)) return undefined;
  let stateSignal = '';
  let stateElement: Element | null = element;
  for (let depth = 0; depth < 5 && stateElement !== null; depth += 1, stateElement = stateElement.parentElement) {
    stateSignal += ` ${stateElement.id} ${stateElement.className} ${stateElement.getAttribute('aria-disabled') ?? ''} ${stateElement.getAttribute('aria-busy') ?? ''}`;
  }
  if (INACTIVE_CONTROL_PATTERN.test(stateSignal)) return undefined;
  return { provider: providerFor(element), rect, explicit: element.hasAttribute('data-slider-activator') };
}

function activatorForHandle(handle: Element): SliderActivatorSnapshot | undefined {
  const handleRect = rectFor(handle);
  if (!handleSized(handleRect)) return undefined;
  let current = handle.parentElement;
  for (let depth = 0; depth < 5 && current !== null; depth += 1, current = current.parentElement) {
    const rect = rectFor(current);
    if (rect !== undefined && trackHinted(current) && rect.width >= Math.max(120, handleRect.width * 3) && rect.height <= Math.max(100, handleRect.height * 2.5) &&
      containsRect(rect, handleRect, 8) && activationHinted(current)) {
      return { provider: providerFor(current), rect: handleRect, explicit: current.hasAttribute('data-slider-activator') || handle.hasAttribute('data-slider-activator') };
    }
  }
  return undefined;
}

function handleActivatorCandidates(root: ParentNode): SliderActivatorSnapshot[] {
  const activators = new Map<string, SliderActivatorSnapshot>();
  for (const handle of handleCandidates(root)) {
    const activator = activatorForHandle(handle);
    if (activator !== undefined) activators.set(`${activator.provider}|${rounded(activator.rect)}`, activator);
  }
  return [...activators.values()];
}

function activatorElements(root: ParentNode): { element: Element; activator: SliderActivatorSnapshot }[] {
  const candidates: { element: Element; activator: SliderActivatorSnapshot }[] = [];
  for (const element of hintedElements(root, ACTIVATOR_CANDIDATE_SELECTORS)) {
    const activator = activatorFor(element);
    if (activator !== undefined) candidates.push({ element, activator });
  }
  return candidates.filter((candidate) => !candidates.some((outer) => outer.element !== candidate.element && outer.element.contains(candidate.element)));
}

function activatorCandidates(root: ParentNode): SliderActivatorSnapshot[] {
  const activators = new Map<string, SliderActivatorSnapshot>();
  for (const { activator } of activatorElements(root)) activators.set(`${activator.provider}|${rounded(activator.rect)}`, activator);
  return [...activators.values()];
}

export function visibleSliderInteractionTarget(root: ParentNode = document): Element | undefined {
  return visibleSliderTargets(root)?.handle;
}

export function visibleSliderTargets(root: ParentNode = document): { handle: Element; track?: Element; image?: Element } | undefined {
  const handles = handleCandidates(root);
  for (const handle of handles) {
    const handleRect = rectFor(handle);
    const challenge = challengeRoot(handle);
    if (!handleSized(handleRect) || challenge === undefined) continue;
    const track = trackFor(challenge, handle, handleRect);
    const image = track === undefined ? undefined : imageFor(challenge, track.rect);
    if (track !== undefined && image !== undefined && hasPuzzleWidgetEvidence(challenge, image, track.element, handle)) {
      return { handle, track: track.element, image: image.element };
    }
  }
  for (const handle of handles) if (activatorForHandle(handle) !== undefined) return { handle };
  const activator = activatorElements(root)[0];
  if (activator !== undefined) return { handle: activator.element };
  return undefined;
}

export async function discoverSliderChallenge(root: ParentNode = document, bound?: SliderBindingElements | null): Promise<SliderChallengeDiscovery> {
  if (bound === null) return { state: 'not-found' };
  if (bound) {
    const challenge = await snapshotForHandle(bound.handle, bound);
    return challenge ? { state: 'ready', challenge } : { state: 'unsupported' };
  }
  const snapshots = (await Promise.all(handleCandidates(root).map((handle) => snapshotForHandle(handle)))).filter((value): value is SliderChallengeSnapshot => value !== undefined);
  const uniqueCandidates = new Map<string, SliderChallengeSnapshot>();
  for (const snapshot of snapshots) {
    const key = [rounded(snapshot.challenge), rounded(snapshot.image), rounded(snapshot.track)].join('|');
    const existing = uniqueCandidates.get(key);
    if (existing === undefined || snapshot.handle.width * snapshot.handle.height > existing.handle.width * existing.handle.height) uniqueCandidates.set(key, snapshot);
  }
  const candidates = [...uniqueCandidates.values()];
  if (candidates.length === 1) return { state: 'ready', challenge: candidates[0]! };
  if (candidates.length > 1) return { state: 'ambiguous' };
  const handleActivators = handleActivatorCandidates(root);
  if (handleActivators.length === 1) return { state: 'activatable', activator: handleActivators[0]! };
  if (handleActivators.length > 1) return { state: 'ambiguous' };
  const activators = activatorCandidates(root);
  if (activators.length === 1) return { state: 'activatable', activator: activators[0]! };
  return { state: activators.length > 1 ? 'ambiguous' : 'not-found' };
}

export type SliderOutcome = 'success' | 'failure' | 'pending' | 'absent' | 'uncertain';

function visibleOutcomeText(root: ParentNode, bound?: SliderBindingElements | null): string {
  const selectors = '[role="status"], [class*="success"], [class*="error"], [class*="fail"], [class*="result"]';
  const challenge = bound === undefined || bound === null ? undefined : challengeRoot(bound.handle);
  return [...root.querySelectorAll(selectors)]
    .filter((element) => rectFor(element) !== undefined)
    .filter((element) => element.closest('[data-slider-captcha], [class*="captcha"], [class*="Captcha"], [class*="geetest"], [class*="verification"]') !== null || challenge?.contains(element) === true)
    .map((element) => `${element.className} ${element.textContent ?? ''}`)
    .join('\n');
}

/** The widget container a verdict is read from: its text carries the result even when nothing is classed as a status. */
function outcomeContainer(root: ParentNode, bound?: SliderBindingElements | null): Element | undefined {
  const boundRoot = bound?.handle.closest('[data-slider-captcha]');
  if (boundRoot !== null && boundRoot !== undefined) return boundRoot;
  const handles = handleCandidates(root);
  return handles.length === 1 ? challengeRoot(handles[0]!) : undefined;
}

function containerText(container: Element): string {
  return [...container.querySelectorAll('*')]
    .filter((element) => element.children.length === 0 && rectFor(element) !== undefined)
    .map((element) => element.textContent ?? '')
    .join(' ');
}

/** Visible wording of the challenge at this moment, recorded so a missing verdict can be read afterwards. */
export function sliderOutcomeText(root: ParentNode = document, bound?: SliderBindingElements | null): string {
  const container = outcomeContainer(root, bound);
  const parts = [visibleOutcomeText(root, bound), container === undefined ? '' : containerText(container)];
  return parts.join('\n').replace(/\s+/g, ' ').trim().slice(0, 400);
}

export async function observeSliderOutcome(previousRevision: string, root: ParentNode = document, bound?: SliderBindingElements | null): Promise<SliderOutcome> {
  const current = await discoverSliderChallenge(root, bound);
  // A widget that collapses back to its trigger is indistinguishable from one that was solved: both
  // leave the expanded challenge gone, and only the server knows which. Report it as gone, not failed.
  if (current.state === 'activatable' || current.state === 'not-found') return 'absent';
  if (current.state !== 'ready') return 'uncertain';
  const text = sliderOutcomeText(root, bound);
  if (/(验证成功|校验成功|验证通过|校验通过|通过验证|滑动成功|\bsuccess\b|\bverified\b|\bpassed\b|\byou beat\s+\d+%|超过了?\s*\d+%)/i.test(text)) return 'success';
  if (/(验证失败|校验失败|请重试|再试一次|拖动失败|\bfailed\b|\btry again\b|\bretry\b)/i.test(text)) return 'failure';
  // A changed revision means a different picture, not a rejected one: vendors that bake the piece into
  // the background change the bytes on success too. Only the wording above may claim a rejection.
  return current.challenge.revision === previousRevision ? 'pending' : 'uncertain';
}
