import { AUTO_FILL_CONFIDENCE_DEFAULT } from '../core/confidence-policy';
import { selectAutoFillCandidate } from '../core/auto-fill-decision';
import { evaluateLocation } from '../core/candidate-locator';
import { matchCaptchaField } from '../core/field-matcher';
import type { OcrResult, RecognitionMode, WorkflowResult } from '../core/types';
import { RECOGNITION_MODES } from '../core/types';
import { fillEmptyField, fillPlaceholderField, replaceField } from './field-fill';
import type { ImageAcquisitionResult } from './image-source';
import { snapshotForImage, type ImageDetailSnapshot, type TextFieldElement } from './dom-snapshot';

export type WorkflowTrigger = 'automatic' | 'explicit' | 'context';
export interface CaptchaWorkflow { run(image: HTMLImageElement, trigger: WorkflowTrigger): Promise<WorkflowResult>; cancel?(image: HTMLImageElement): void; cancelAll?(): void; invalidate?(image: HTMLImageElement): void; }
export interface CaptchaWorkflowOptions { snapshot?: (image: HTMLImageElement) => ImageDetailSnapshot | undefined; acquire: (image: HTMLImageElement) => Promise<ImageAcquisitionResult>; recognize: (dataUrl: string, revision: string, modes: readonly RecognitionMode[]) => Promise<readonly OcrResult[]>; recognitionModes?: () => readonly RecognitionMode[]; autoFillEnabled?: () => boolean; directFillEnabled?: () => boolean; autoFillConfidence?: () => number; boundField?: (image: HTMLImageElement) => TextFieldElement | null | undefined; }
interface RequestRecord { revision: string; priority: number; token: number; promise: Promise<WorkflowResult>; generation: number; settled: boolean; boundTarget?: TextFieldElement; }
const priority = (trigger: WorkflowTrigger): number => trigger === 'automatic' ? 0 : 1;
function errorResult(candidateId: string, error: unknown): WorkflowResult { const code = typeof error === 'object' && error !== null && 'code' in error ? (error as { code?: string }).code : undefined; return code === 'model_unavailable' ? { state: 'model_unavailable', candidateId } : { state: 'recognition_failed', candidateId }; }
export function createCaptchaWorkflow(options: CaptchaWorkflowOptions): CaptchaWorkflow {
  const snapshot = options.snapshot ?? snapshotForImage;
  const pageState = () => ({
    url: location.href,
    records: new WeakMap<HTMLImageElement, RequestRecord>(),
    lastWritten: new WeakMap<TextFieldElement, string>(),
  });
  let page = pageState();
  const syncPage = () => { if (page.url !== location.href) page = pageState(); };
  let generation = 0;
  let sequence = 0;
  const stale = (candidateId: string): WorkflowResult => ({ state: 'stale', candidateId });
  const valid = (image: HTMLImageElement, record: RequestRecord) => page.url === location.href
    && page.records.get(image) === record && generation === record.generation;
  async function execute(image: HTMLImageElement, first: ImageDetailSnapshot, record: RequestRecord, trigger: WorkflowTrigger): Promise<WorkflowResult> {
    const { lastWritten } = page;
    const candidateId = first.candidate.id;
    const focusedAtStart = document.activeElement;
    const initiallyEmptyFocus = (focusedAtStart instanceof HTMLInputElement || focusedAtStart instanceof HTMLTextAreaElement)
      && focusedAtStart.value === '' ? focusedAtStart : undefined;
    // A user asking for a reading is itself a reason to read the image. It is not a reason to write a
    // field: without an evidence tier a wrong picture fills the wrong answer silently.
    const unverified = record.boundTarget === undefined
      && !evaluateLocation({ bound: false, candidate: first.candidate.candidate }).eligible;
    let acquired: ImageAcquisitionResult; try { acquired = await options.acquire(image); } catch { return { state: 'image_unavailable', candidateId }; }
    if (!valid(image, record)) return stale(candidateId);
    if (acquired.state !== 'ready') return acquired.reason === 'permission' ? { state: 'permission_denied', candidateId } : acquired.reason === 'stale' ? stale(candidateId) : { state: 'image_unavailable', candidateId, reason: acquired.reason };
    let results: readonly OcrResult[]; try { results = await options.recognize(acquired.dataUrl, acquired.revision, options.recognitionModes?.() ?? RECOGNITION_MODES); } catch (error) { return errorResult(candidateId, error); }
    const current = snapshot(image); if (!valid(image, record) || current === undefined || current.candidate.revision !== first.candidate.revision) return stale(candidateId);
    const chosen = selectAutoFillCandidate(results, options.autoFillConfidence?.() ?? AUTO_FILL_CONFIDENCE_DEFAULT); if (!chosen) return { state: 'needs_confirmation', candidateId, displayText: '', fieldIds: current.fields.map((field) => field.id), reason: 'unusable_result' }; const selected = chosen.candidate;
    if (options.boundField?.(image) !== record.boundTarget) return stale(candidateId);
    const bound = record.boundTarget && current.fields.find((field) => field.element === record.boundTarget);
    if (record.boundTarget && !bound) return stale(candidateId);
    const match = bound ? { state: 'unique' as const, winner: bound.field } : matchCaptchaField(image, current.fields.map((field) => field.field));
    const noField = () => ({
      state: 'no_field' as const, candidateId, displayText: selected.displayText,
      fillValue: selected.fillValue, confidence: selected.confidence, safeToCopy: chosen.safe,
    });
    if (match.state === 'none') return noField();
    if (unverified) {
      return {
        state: 'needs_confirmation', candidateId, displayText: selected.displayText, fillValue: selected.fillValue, confidence: selected.confidence,
        fieldIds: match.state === 'unique' ? [match.winner.id] : match.candidates.map((entry) => entry.field.id),
        reason: 'unverified_image',
      };
    }
    // Refreshing an image never grants permission to bypass the automatic safety checks.
    const direct = trigger !== 'automatic' && options.directFillEnabled?.() === true;
    if (!chosen.safe && !direct) return {
      state: 'needs_confirmation', candidateId, displayText: selected.displayText,
      fillValue: selected.fillValue, confidence: selected.confidence,
      fieldIds: match.state === 'unique' ? [match.winner.id] : match.candidates.map((item) => item.field.id),
      reason: chosen.belowThreshold ? 'low_confidence' : 'ambiguous_reading',
    };
    if (options.autoFillEnabled?.() === false) return { state: 'needs_confirmation', candidateId, displayText: selected.displayText, fillValue: selected.fillValue, confidence: selected.confidence, fieldIds: match.state === 'unique' ? [match.winner.id] : match.candidates.map((item) => item.field.id), reason: 'auto_fill_disabled' };
    if (match.state !== 'unique' && trigger !== 'automatic' && initiallyEmptyFocus && document.activeElement === initiallyEmptyFocus) {
      const focused = initiallyEmptyFocus;
      const focusedId = current.fields.find((field) => field.element === focused)?.id ?? 'focused-field';
      const focusedFill = fillEmptyField(focused, selected.fillValue);
      if (focusedFill.state === 'filled') {
        lastWritten.set(focused, selected.fillValue);
        return { state: 'filled', candidateId, fieldId: focusedId, displayText: selected.displayText, fillValue: selected.fillValue, confidence: selected.confidence };
      }
    }
    if (match.state === 'ambiguous' && !direct) return { state: 'needs_confirmation', candidateId, displayText: selected.displayText, fillValue: selected.fillValue, confidence: selected.confidence, fieldIds: match.candidates.map((item) => item.field.id), reason: 'ambiguous_field' };
    const resolvedField = match.state === 'unique' ? match.winner : match.candidates[0]!.field;
    const target = current.fields.find((field) => field.id === resolvedField.id); if (!target || !valid(image, record)) return stale(candidateId);
    const initial = first.fields.find((field) => field.element === target.element);
    const value = target.element.value;
    const placeholderValue = target.field.placeholderValue;
    const previousValue = value !== '' && value !== placeholderValue ? value : undefined;
    const changed = initial?.field.value !== value;
    if (changed && previousValue === undefined) return stale(candidateId);
    if (previousValue !== undefined && (changed || (!direct && lastWritten.get(target.element) !== value))) {
      return { state: 'needs_confirmation', candidateId, displayText: selected.displayText, fillValue: selected.fillValue, confidence: selected.confidence, fieldIds: [target.id], reason: 'field_not_empty' };
    }
    const fill = value === ''
      ? fillEmptyField(target.element, selected.fillValue)
      : value === placeholderValue
        ? fillPlaceholderField(target.element, selected.fillValue, value)
        : replaceField(target.element, selected.fillValue);
    if (fill.state === 'filled') {
      lastWritten.set(target.element, selected.fillValue);
      return {
        state: 'filled',
        candidateId,
        fieldId: target.id,
        displayText: selected.displayText,
        fillValue: selected.fillValue,
        confidence: selected.confidence,
        ...(previousValue !== undefined && previousValue !== selected.fillValue ? { previousValue } : {}),
      };
    }
    return fill.state === 'stale' ? stale(candidateId) : fill.state === 'not_empty' ? { state: 'needs_confirmation', candidateId, displayText: selected.displayText, fillValue: selected.fillValue, confidence: selected.confidence, fieldIds: [target.id], reason: 'field_not_empty' } : noField();
  }
  return {
    cancel(image) { page.records.delete(image); },
    invalidate(image) { page.records.delete(image); },
    cancelAll() { generation += 1; syncPage(); },
    run(image, trigger) {
      syncPage();
      const { records } = page;
      const first = snapshot(image);
      const boundTarget = options.boundField?.(image);
      if (!first || boundTarget === null || (!boundTarget && trigger === 'automatic' && !evaluateLocation({ bound: false, candidate: first.candidate.candidate }).eligible)) return Promise.resolve({ state: 'no_candidate' });
      const current = records.get(image);
      const requestPriority = priority(trigger);
      if (current && !current.settled && current.generation === generation && current.revision === first.candidate.revision && current.boundTarget === boundTarget && current.priority >= requestPriority) return current.promise;
      const record: RequestRecord = { revision: first.candidate.revision, priority: requestPriority, token: ++sequence, generation, settled: false, boundTarget, promise: Promise.resolve<WorkflowResult>({ state: 'stale', candidateId: first.candidate.id }) };
      record.promise = execute(image, first, record, trigger);
      record.promise.then(() => { record.settled = true; }, () => { record.settled = true; });
      records.set(image, record);
      return record.promise;
    },
  };
}
