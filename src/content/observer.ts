import { captchaKeyword } from '../core/candidate-scorer';
import { evaluateLocation, locatePage, type LocatorTier } from '../core/candidate-locator';
import { imageRevision, imageSourceHost, imageSourceSummary, isVisible, noteImageLoaded, snapshotImages } from './dom-snapshot';
import type { CaptchaWorkflow } from './workflow';

export interface CaptchaObserver { disconnect(): void }
export interface CaptchaScanSkip {
  candidateId: string;
  width: number;
  height: number;
  /** Evidence tier the page reached. `none` means nothing qualified. */
  tier: LocatorTier;
  reason: 'no_evidence' | 'ambiguous_page';
  source: string;
  sourceHost?: string;
  nearbyMatch?: string;
  scoreReasons?: string;
  inForm?: boolean;
  nearShortInput?: boolean;
}
export interface CaptchaObserverOptions { onSkip?(skip: CaptchaScanSkip): void; boundImage?(): HTMLImageElement | null | undefined }

export function observeCaptchaImages(workflow: CaptchaWorkflow, root: Document = document, options: CaptchaObserverOptions = {}): CaptchaObserver {
  let active = true;
  let scanTimer: ReturnType<typeof setTimeout> | undefined;
  let selected: { image: HTMLImageElement; revision: string } | undefined;
  let filled: { image: HTMLImageElement; revision: string } | undefined;
  const processed = new WeakMap<HTMLImageElement, string>();
  const reportedSkips = new WeakMap<HTMLImageElement, string>();

  const describeSkip = (
    snapshot: ReturnType<typeof snapshotImages>[number],
    reason: CaptchaScanSkip['reason'],
    tier: LocatorTier,
    reasons: readonly string[],
  ): CaptchaScanSkip => {
    const sourceHost = imageSourceHost(snapshot.element);
    const nearbyMatch = captchaKeyword(snapshot.candidate.nearbyText);
    return {
      candidateId: snapshot.id,
      width: snapshot.candidate.width,
      height: snapshot.candidate.height,
      tier,
      reason,
      source: imageSourceSummary(snapshot.element),
      ...(sourceHost === undefined ? {} : { sourceHost }),
      ...(nearbyMatch === undefined ? {} : { nearbyMatch }),
      scoreReasons: reasons.join(' | '),
      inForm: snapshot.candidate.inForm,
      nearShortInput: snapshot.candidate.nearShortInput,
    };
  };

  const scan = (): void => {
    if (!active) return;
    const bound = options.boundImage?.();
    if (bound === null) { selected = undefined; return; }
    if (filled !== undefined) {
      if (filled.image.isConnected && isVisible(filled.image) && imageRevision(filled.image) === filled.revision) return;
      filled = undefined;
    }

    const snapshots = snapshotImages(root);
    const entries = snapshots.map((snapshot) => ({
      item: snapshot,
      input: { bound: bound !== undefined && snapshot.element === bound, candidate: snapshot.candidate },
    }));
    // A user binding is a page-level statement: it answers the question the locator asks, so the
    // bound image is the only entry considered and it enters at the strongest tier.
    const considered = bound === undefined ? entries : entries.filter((entry) => entry.input.bound);
    const location = locatePage(considered);

    if (location.winner === null) {
      selected = undefined;
      if (bound !== undefined) return;
      const strongest = [...considered]
        .map((entry) => ({ entry, verdict: evaluateLocation(entry.input) }))
        .sort((left, right) => Number(right.verdict.eligible) - Number(left.verdict.eligible))[0];
      const tie = considered.find((entry) => location.tied.includes(entry.item)) ?? strongest?.entry;
      if (tie === undefined) return;
      const reason = location.tier === 'none' ? 'no_evidence' : 'ambiguous_page';
      const reasons = strongest?.verdict.reasons ?? location.reasons;
      if (reportedSkips.get(tie.item.element) === tie.item.revision) return;
      reportedSkips.set(tie.item.element, tie.item.revision);
      options.onSkip?.(describeSkip(tie.item, reason, location.tier, reasons));
      return;
    }

    const image = location.winner.element;
    const revision = location.winner.revision;
    if (processed.get(image) === revision) return;

    selected = { image, revision };
    processed.set(image, revision);
    void workflow.run(image, 'automatic').then((result) => {
      if (!active || selected?.image !== image || selected.revision !== revision) return;
      if (result.state === 'filled') filled = { image, revision };
      if (result.state === 'no_field') processed.delete(image);
    });
  };

  const scheduleScan = (): void => {
    if (!active) return;
    if (scanTimer !== undefined) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      scanTimer = undefined;
      scan();
    }, 150);
  };

  scan();
  const onLoad = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof HTMLImageElement) || !isVisible(target)) return;
    noteImageLoaded(target);
    scheduleScan();
  };
  const contextNode = (node: Node): Element | undefined => node instanceof Element ? node : node.parentElement ?? undefined;
  const relevant = (node: Element): boolean => node instanceof HTMLImageElement || node.matches('input, label, form, fieldset, select, textarea') || node.querySelector('img, input, label, form, fieldset, select, textarea') !== null;
  const observer = new MutationObserver((records) => {
    if (records.some((record) => {
      const target = contextNode(record.target);
      if (target?.closest('[data-local-captcha-status]')) return false;
      if (record.type === 'attributes') return target !== undefined && relevant(target);
      if (record.type === 'characterData') return target !== undefined && relevant(target);
      return [...record.addedNodes, ...record.removedNodes].some((node) => {
        const element = contextNode(node);
        return element !== undefined && !element.closest('[data-local-captcha-status]') && relevant(element);
      });
    })) scheduleScan();
  });
  observer.observe(root.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src', 'srcset', 'class', 'style', 'hidden', 'open', 'disabled', 'readonly', 'aria-label', 'aria-labelledby', 'placeholder', 'name', 'id', 'for'] });
  root.addEventListener('load', onLoad, true);

  return {
    disconnect() {
      active = false;
      observer.disconnect();
      root.removeEventListener('load', onLoad, true);
      if (scanTimer !== undefined) clearTimeout(scanTimer);
      workflow.cancelAll?.();
    },
  };
}
