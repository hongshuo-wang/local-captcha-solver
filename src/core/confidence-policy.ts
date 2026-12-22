import type { RecognitionMode } from './types';

/**
 * Automatic filling accepts a result whose confidence reaches the user's threshold. One number covers
 * every recognition mode and the user owns it: the range bounds it, and the default is the product
 * trade-off that keeps automatic filling useful while rejecting the known confident wrong readings.
 * Tightening it further is a user decision.
 */
export const AUTO_FILL_CONFIDENCE_MIN_PERCENT = 80;
export const AUTO_FILL_CONFIDENCE_MAX_PERCENT = 99;
export const AUTO_FILL_CONFIDENCE_DEFAULT = 0.95;

/**
 * The floor one character must clear before its reading may fill automatically. The mean hides a weak
 * column in a long string: eleven 0.99 characters lift a single 0.30 to 0.93, which passes the
 * threshold. This is the same length-independent bar the mean cannot express.
 */
export const WEAKEST_CHARACTER_FLOOR = 0.6;

export type ConfidenceCandidate =
  | { kind: 'invalid'; reason: string }
  | { kind: 'plain' | 'arithmetic'; displayText: string; fillValue: string; confidence: number; mode: RecognitionMode };

/** Whole percent steps: the stored number and the control the user moves are the same value. */
export function normalizeAutoFillConfidence(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return AUTO_FILL_CONFIDENCE_DEFAULT;
  return Math.min(AUTO_FILL_CONFIDENCE_MAX_PERCENT, Math.max(AUTO_FILL_CONFIDENCE_MIN_PERCENT, Math.round(value * 100))) / 100;
}

/** Confidence boundaries are inclusive; structurally invalid results are never eligible. */
export function canAutoFill(result: ConfidenceCandidate, threshold: number = AUTO_FILL_CONFIDENCE_DEFAULT): boolean {
  return result.kind !== 'invalid' && Number.isFinite(result.confidence) && result.confidence >= threshold;
}
