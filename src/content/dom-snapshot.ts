import type { CandidateSnapshot } from '../core/candidate-scorer';
import { hasCaptchaFieldSemantics, type FieldSnapshot } from '../core/field-matcher';
import { isEligibleField } from './field-fill';

export interface ImageSnapshot { id: string; element: HTMLImageElement; revision: string; candidate: CandidateSnapshot }
export type TextFieldElement = HTMLInputElement | HTMLTextAreaElement;
export interface SnapshotField { id: string; element: TextFieldElement; field: FieldSnapshot }
export interface ImageDetailSnapshot { candidate: ImageSnapshot; fields: readonly SnapshotField[] }

const imageIds = new WeakMap<HTMLImageElement, string>();
const fieldIds = new WeakMap<TextFieldElement, string>();
const loadRevisions = new WeakMap<HTMLImageElement, number>();
let nextId = 1;
function idFor<T extends Element>(element: T, ids: WeakMap<T, string>, prefix: string): string { let id = ids.get(element); if (!id) { id = `${prefix}-${nextId++}`; ids.set(element, id); } return id; }
export function isVisible(element: Element): boolean { for (let node: Element | null = element; node; node = node.parentElement) { if (node.hasAttribute('hidden')) return false; const style = globalThis.getComputedStyle?.(node); if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false; } return true; }
function dimensions(image: HTMLImageElement): readonly [number, number] { return [image.naturalWidth || image.width || 0, image.naturalHeight || image.height || 0]; }
export function imageRevision(image: HTMLImageElement): string { const [width, height] = dimensions(image); return [image.currentSrc, image.src, image.getAttribute('srcset') ?? '', width, height, loadRevisions.get(image) ?? 0].join('|'); }
export function noteImageLoaded(image: HTMLImageElement): void { loadRevisions.set(image, (loadRevisions.get(image) ?? 0) + 1); }
function eligible(field: TextFieldElement): boolean {
  return isVisible(field) && isEligibleField(field);
}
function labelFor(field: TextFieldElement): string {
  const owner = field.ownerDocument;
  const labels = field.labels ? [...field.labels].map((label) => label.textContent ?? '') : [];
  const explicit = field.id ? owner.querySelector(`label[for="${CSS.escape(field.id)}"]`)?.textContent ?? '' : '';
  const attributes = ['id', 'name', 'class', 'title', 'placeholder', 'aria-label', 'aria-labelledby', 'data-label', 'data-placeholder'].map((name) => field.getAttribute(name) ?? '');
  const labelledBy = field.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => owner.getElementById(id)?.textContent ?? '').join(' ') ?? '';
  const parent = field.parentElement;
  const parentText = parent !== null && parent !== owner.body && parent !== owner.documentElement ? parent.textContent?.slice(0, 300) ?? '' : '';
  const adjacentText = [field.previousElementSibling?.textContent ?? '', field.nextElementSibling?.textContent ?? ''].join(' ').slice(0, 300);
  return [...labels, explicit, ...attributes, labelledBy, parentText, adjacentText].filter(Boolean).join(' ').trim();
}
function normalizedText(value: string): string { return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase(); }
function legacyPlaceholderValue(field: TextFieldElement, labelText: string): string | undefined {
  if (field.value === '' || field.value !== field.defaultValue || !hasCaptchaFieldSemantics(labelText)) return undefined;
  const value = normalizedText(field.value);
  const markers = ['placeholder', 'title', 'aria-label', 'data-placeholder'].map((name) => normalizedText(field.getAttribute(name) ?? ''));
  return value !== '' && markers.includes(value) ? field.value : undefined;
}
function distance(a: Element, b: Element): number { const ar = a.getBoundingClientRect(); const br = b.getBoundingClientRect(); return Math.hypot((ar.left + ar.width / 2) - (br.left + br.width / 2), (ar.top + ar.height / 2) - (br.top + br.height / 2)); }
/**
 * An image inside a slider widget is a puzzle layer, never a text CAPTCHA. Reading it produces a
 * confident-looking answer for a picture that is not a code — the widget around it decides instead.
 */
const SLIDER_WIDGET_SEMANTICS = /geetest|yidun|tcaptcha|aliyuncaptcha|vc-captcha|captcha-verify|puzzle|jigsaw|slice|拼图|滑动验证|拖动/i;
const SLIDER_CONTROL_HINT = '[role="slider"], [draggable="true"], [class*="slider"], [class*="drag"], [class*="thumb"], [class*="handle"], [class*="btn_click"], [class*="radar"], canvas';
function insideSliderWidget(image: Element): boolean {
  const owner = image.ownerDocument;
  for (let element = image.parentElement; element !== null && element !== owner.body && element !== owner.documentElement; element = element.parentElement) {
    if (element.hasAttribute('data-slider-captcha')) return true;
    if (!SLIDER_WIDGET_SEMANTICS.test(`${element.id} ${element.className}`)) continue;
    if (element.querySelector(SLIDER_CONTROL_HINT) !== null) return true;
  }
  return false;
}

/** Everything the extension needs to score one image, whether or not discovery would consider it. */
function describeImage(image: HTMLImageElement, root: Document): ImageSnapshot {
  const [width, height] = dimensions(image);
  const nearby = image.parentElement?.textContent ?? '';
  const form = image.closest('form');
  const nearbyFields = [...(form?.querySelectorAll<TextFieldElement>('input, textarea') ?? root.querySelectorAll<TextFieldElement>('input, textarea'))]
    .filter((field) => eligible(field) && distance(image, field) <= 300);
  const fieldText = nearbyFields.map(labelFor).filter(Boolean).join(' ');
  return {
    id: idFor(image, imageIds, 'image'),
    element: image,
    revision: imageRevision(image),
    candidate: {
      attrText: [image.alt, image.title, image.id, image.className, image.getAttribute('name')].filter(Boolean).join(' '),
      nearbyText: `${nearby} ${fieldText}`.trim().slice(0, 1000),
      width,
      height,
      inForm: form !== null,
      nearShortInput: nearbyFields.length > 0,
    },
  };
}

export function snapshotImages(root: Document = document): readonly ImageSnapshot[] {
  return [...root.querySelectorAll('img')]
    .filter((image) => isVisible(image) && !image.closest('pre, code, [data-local-captcha-status]') && !insideSliderWidget(image))
    .map((image) => describeImage(image, root));
}

export function imageSourceSummary(image: HTMLImageElement): string {
  const source = image.currentSrc || image.getAttribute('src') || '';
  if (source.startsWith('data:')) return '内嵌图片';
  if (source.startsWith('blob:')) return '临时图片';
  try {
    const pathname = new URL(source, location.href).pathname;
    const name = pathname.split('/').filter(Boolean).at(-1) ?? pathname;
    return name.slice(0, 80) || '页面图片';
  } catch { return '页面图片'; }
}

export function imageSourceHost(image: HTMLImageElement): string | undefined {
  const source = image.currentSrc || image.getAttribute('src') || '';
  try {
    const { protocol, hostname } = new URL(source, location.href);
    return (protocol === 'http:' || protocol === 'https:') && hostname !== location.hostname ? hostname : undefined;
  } catch { return undefined; }
}
export function snapshotForImage(image: HTMLImageElement, root: Document = document): ImageDetailSnapshot | undefined {
  // A bound image is read even when discovery would skip it: the user pointed at this one.
  const candidate = snapshotImages(root).find((item) => item.element === image) ?? (isVisible(image) ? describeImage(image, root) : undefined);
  if (candidate === undefined) return undefined;
  const form = image.closest('form');
  const fields = [...root.querySelectorAll<TextFieldElement>('input, textarea')].filter(eligible).map((element) => {
    const labelText = labelFor(element);
    return {
      id: idFor(element, fieldIds, 'field'),
      element,
      field: {
        id: idFor(element, fieldIds, 'field'),
        type: element instanceof HTMLTextAreaElement ? 'textarea' : element.type,
        value: element.value,
        replaceable: true,
        visible: true,
        disabled: element.disabled,
        readOnly: element.readOnly,
        distance: distance(image, element),
        sameForm: form !== null && element.closest('form') === form,
        labelText,
        placeholderValue: legacyPlaceholderValue(element, labelText),
      },
    };
  });
  return { candidate, fields };
}
