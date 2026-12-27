import { bindingScope, type BindingKind, type CaptchaBinding } from '../platform/binding-store';
import { isVisible } from './dom-snapshot';
import { isEligibleField, type TextFieldElement } from './field-fill';
import { BINDING_ATTRIBUTES, type BindingTargetDiagnostic } from '../platform/binding-diagnostics';

export function pageBinding<K extends BindingKind>(bindings: readonly CaptchaBinding[], kind: K, pageUrl = location.href): Extract<CaptchaBinding, { kind: K }> | undefined {
  return bindings.find((binding) => binding.kind === kind && binding.scope === bindingScope(pageUrl)) as Extract<CaptchaBinding, { kind: K }> | undefined;
}

function visibleBindingMatches(selector: string, root: ParentNode): Element[] {
  return [...root.querySelectorAll(selector)].filter(element => element.isConnected && isVisible(element));
}

export function bindingTargetState(binding: CaptchaBinding, root: ParentNode = document): 'ready' | 'waiting' | 'ambiguous' | 'unsupported' {
  const selectors = binding.kind === 'text' ? [binding.image, binding.field] : [binding.image, binding.handle, binding.track];
  try {
    const matches = selectors.map(selector => visibleBindingMatches(selector, root));
    if (matches.some(targets => targets.length > 1)) return 'ambiguous';
    if (matches.some(targets => targets.length === 0)) return 'waiting';
    if (binding.kind === 'text' && matches[0]?.[0] instanceof HTMLImageElement) {
      const field = matches[1]?.[0];
      if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && (field.disabled || field.readOnly)) return 'waiting';
    }
    const targets = binding.kind === 'text' ? textTargets(matches[0]?.[0], matches[1]?.[0])
      : sliderTargets(matches[0]?.[0], matches[1]?.[0], matches[2]?.[0]);
    return targets ? 'ready' : 'unsupported';
  } catch { return 'unsupported'; }
}

export function textBindingImageTarget(target: Element, event: Event): HTMLImageElement | undefined {
  if (target.closest('input,textarea,select')) return undefined;
  if (target instanceof HTMLImageElement && isVisible(target)) return target;
  for (let depth = 0, container: Element | null = target; container !== null && container !== document.body && depth < 4; container = container.parentElement, depth += 1) {
    const images = [...container.querySelectorAll('img')].filter(isVisible);
    if (images.length === 1) return images[0];
  }
  if (event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0)) {
    const hits = [...document.querySelectorAll('img')].filter(image => {
      const rect = image.getBoundingClientRect();
      return isVisible(image) && rect.width > 0 && rect.height > 0 && event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
    });
    return hits.length === 1 ? hits[0] : undefined;
  }
  return undefined;
}

export function resolveBindingElement(selector: string, root: ParentNode = document): Element | undefined {
  try {
    const matches = visibleBindingMatches(selector, root);
    return matches.length === 1 ? matches[0] : undefined;
  } catch { return undefined; }
}

// Element Plus regenerates this numeric ID when a form is recreated.
const ELEMENT_PLUS_GENERATED_ID = /^el-id-\d+-\d+$/;

function selectorParts(element: Element): string[] {
  const tag = element.localName;
  const parts: string[] = [];
  if (element.id && !ELEMENT_PLUS_GENERATED_ID.test(element.id) && !/\d{6,}|[a-f\d]{12,}/i.test(element.id)) {
    parts.push(`${tag}#${CSS.escape(element.id)}`);
  }
  for (const name of ['data-testid', 'data-test', 'name', 'aria-label', 'placeholder']) {
    const value = element.getAttribute(name);
    if (value && value.length <= 100) parts.push(`${tag}[${name}=${CSS.escape(value)}]`);
  }
  const classes = [...element.classList].filter((name) => !/^(?:active|open|show|hidden|visible|focus|hover|selected|disabled|is-|has-)/i.test(name) && name.length <= 100);
  parts.push(...classes.map((name) => `${tag}.${CSS.escape(name)}`));
  if (classes.length > 1) parts.push(`${tag}${classes.map((name) => `.${CSS.escape(name)}`).join('')}`);
  return [...new Set([...parts, tag])];
}

export function bindingTargetDiagnostic(element: Element): BindingTargetDiagnostic {
  const tag = element.localName;
  return {
    tag: ['input', 'textarea', 'img', 'canvas', 'button', 'div', 'span', 'label', 'form'].includes(tag) ? tag as BindingTargetDiagnostic['tag'] : 'other',
    ...(element instanceof HTMLInputElement ? { inputType: element.type as BindingTargetDiagnostic['inputType'] } : {}),
    attributes: BINDING_ATTRIBUTES.filter(name => Boolean(element.getAttribute(name))),
    connected: element.isConnected,
    visible: isVisible(element),
  };
}

function nthOfTypeSelector(element: Element): string {
  const tag = element.localName;
  const parent = element.parentElement;
  if (!parent) return tag;
  const siblings = [...parent.children].filter((child) => child.localName === tag);
  if (siblings.length <= 1) return tag;
  return `${tag}:nth-of-type(${siblings.indexOf(element) + 1})`;
}

export function inspectBindingTarget(element: Element, root: Document = document): { selector?: string; diagnostic: BindingTargetDiagnostic } {
  const diagnostic: BindingTargetDiagnostic = { ...bindingTargetDiagnostic(element), selectorAttempts: 0 };
  const result = (selector?: string) => ({ selector, diagnostic });
  if (element.ownerDocument !== root || element.getRootNode() !== root || !element.isConnected) return result();
  diagnostic.sameTagCount = visibleBindingMatches(element.localName, root).length;
  const matches = (selector: string, strategy: BindingTargetDiagnostic['strategy']): boolean => {
    if (selector.length > 2048) return false;
    diagnostic.selectorAttempts! += 1;
    try {
      const targets = visibleBindingMatches(selector, root);
      diagnostic.closestMatchCount = Math.min(diagnostic.closestMatchCount ?? Infinity, targets.length);
      if (targets.length !== 1 || targets[0] !== element) return false;
      diagnostic.strategy = strategy;
      return true;
    } catch { return false; }
  };
  const local = selectorParts(element);
  for (const selector of local) {
    const strategy = selector.startsWith(`${element.localName}#`) ? 'id'
      : selector.startsWith(`${element.localName}.`) ? 'class'
      : BINDING_ATTRIBUTES.find(name => selector.startsWith(`${element.localName}[${name}=`)) ?? 'tag';
    if (matches(selector, strategy)) return result(selector);
  }
  const allowPositional = !(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement);
  let path = element.localName;
  let positionalPath = nthOfTypeSelector(element);
  for (let parent = element.parentElement, depth = 0; parent !== null && depth < 5; parent = parent.parentElement, depth += 1) {
    for (const prefix of selectorParts(parent)) {
      for (const suffix of local) {
        const selector = `${prefix} ${suffix}`;
        if (matches(selector, 'ancestor')) return result(selector);
      }
      const selector = `${prefix} > ${path}`;
      if (matches(selector, 'ancestor')) return result(selector);
      if (allowPositional && positionalPath !== path) {
        const positionalSelector = `${prefix} > ${positionalPath}`;
        if (matches(positionalSelector, 'ancestor')) return result(positionalSelector);
      }
    }
    path = `${parent.localName} > ${path}`;
    positionalPath = `${nthOfTypeSelector(parent)} > ${positionalPath}`;
  }
  return result();
}

export function inferSliderTrack(image: Element, handle: Element, root: Document = document): { element: Element; selector: string; diagnostic: BindingTargetDiagnostic } | undefined {
  const imageRect = image.getBoundingClientRect();
  const handleRect = handle.getBoundingClientRect();
  if (imageRect.width < 120 || handleRect.width < 16) return undefined;
  const handleCenterY = handleRect.top + handleRect.height / 2;
  const candidates: { element: Element; rect: DOMRect }[] = [];
  for (let current = handle.parentElement, depth = 0; current !== null && current !== root.body && depth < 6; current = current.parentElement, depth += 1) {
    if (current === image || current.contains(image)) break;
    const rect = current.getBoundingClientRect();
    if (
      rect.width >= Math.max(120, handleRect.width * 3) &&
      rect.width >= imageRect.width * .65 &&
      rect.height <= Math.max(80, handleRect.height * 2.5) &&
      Math.abs(rect.top + rect.height / 2 - handleCenterY) <= Math.max(rect.height, handleRect.height)
    ) {
      candidates.push({ element: current, rect });
    }
  }
  candidates.sort((left, right) => {
    const leftSemantic = /(track|rail|control|bar|slider|sliding|slide|drag)/i.test(`${left.element.id} ${left.element.className}`) ? 0 : 1;
    const rightSemantic = /(track|rail|control|bar|slider|sliding|slide|drag)/i.test(`${right.element.id} ${right.element.className}`) ? 0 : 1;
    if (leftSemantic !== rightSemantic) return leftSemantic - rightSemantic;
    return Math.abs(left.rect.width - imageRect.width) - Math.abs(right.rect.width - imageRect.width);
  });
  for (const candidate of candidates) {
    const { selector, diagnostic } = inspectBindingTarget(candidate.element, root);
    if (selector !== undefined) return { element: candidate.element, selector, diagnostic };
  }
  return undefined;
}

export function selectorForBinding(element: Element, root: Document = document): string | undefined {
  return inspectBindingTarget(element, root).selector;
}

export function resolveTextBinding(binding: Extract<CaptchaBinding, { kind: 'text' }>): { image: HTMLImageElement; field: TextFieldElement } | undefined {
  return textTargets(resolveBindingElement(binding.image), resolveBindingElement(binding.field));
}

function textTargets(image?: Element, field?: Element) {
  if (!(image instanceof HTMLImageElement) || !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || !isEligibleField(field)) return undefined;
  return { image, field };
}

export interface SliderBindingElements { image: Element; handle: Element; track: Element }

export function resolveSliderBinding(binding: Extract<CaptchaBinding, { kind: 'slider' }>): SliderBindingElements | undefined {
  return sliderTargets(resolveBindingElement(binding.image), resolveBindingElement(binding.handle), resolveBindingElement(binding.track));
}

function sliderTargets(image?: Element, handle?: Element, track?: Element): SliderBindingElements | undefined {
  if (!image || !handle || !track || image === handle || image === track || handle === track) return undefined;
  if (track.contains(handle)) return { image, handle, track };
  // A handle overlaid on its track is a sibling in some widgets; the track only has to contain its centre.
  const handleRect = handle.getBoundingClientRect();
  const trackRect = track.getBoundingClientRect();
  const centerX = handleRect.left + handleRect.width / 2;
  const centerY = handleRect.top + handleRect.height / 2;
  return centerX >= trackRect.left - handleRect.width && centerX <= trackRect.right + handleRect.width &&
    centerY >= trackRect.top - handleRect.height && centerY <= trackRect.bottom + handleRect.height
    ? { image, handle, track }
    : undefined;
}
