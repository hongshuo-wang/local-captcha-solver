import { canAutoFill, WEAKEST_CHARACTER_FLOOR, type ConfidenceCandidate } from './confidence-policy';
import { resultInterpreter } from './result-interpreter';
import type { OcrResult } from './types';

/** An arithmetic reading is preferred while it stays within this distance of the best plain reading. */
const ARITHMETIC_CONFIDENCE_DEFICIT = 0.1;
const CONFIDENCE_EPSILON = 1e-12;

type SelectableCandidate = Exclude<ConfidenceCandidate, { kind: 'invalid' }> & {
  requiresConfirmation: boolean;
  /** Lowest per-character probability, when the decoder reports one. */
  weakest?: number;
};

export type SelectableReading = Exclude<ConfidenceCandidate, { kind: 'invalid' }>;

export interface AutoFillDecision {
  /** The reading whose text would be filled. */
  readonly candidate: SelectableReading;
  /** Whether the reading may fill without asking the user. */
  readonly safe: boolean;
  /** Whether the reading itself, ignoring competing readings, fell below the configured threshold. */
  readonly belowThreshold: boolean;
  /** Different proposed values need a user decision, even on automatic refresh. */
  readonly conflicting: boolean;
}

/**
 * Picks the reading to fill and says whether it may be used without confirmation. Lives here, apart
 * from the content workflow, so the benchmark measures this rule instead of a second copy of it.
 */
export function selectAutoFillCandidate(
  results: readonly OcrResult[],
  autoFillThreshold: number,
): AutoFillDecision | undefined {
  const interpreted = resultInterpreter.interpret(results);
  const valid: SelectableCandidate[] = [];
  for (let index = 0; index < interpreted.length; index += 1) {
    const candidate = interpreted[index];
    if (candidate.kind === 'invalid') continue;
    const weakest = results[index]!.weakest;
    valid.push({
      ...candidate,
      mode: results[index]!.mode,
      requiresConfirmation: results[index]!.requiresConfirmation === true,
      ...(typeof weakest === 'number' && Number.isFinite(weakest) ? { weakest } : {}),
    });
  }
  const values = new Map<string, SelectableCandidate>();
  for (const result of valid) {
    const old = values.get(result.fillValue);
    if (!old || result.confidence > old.confidence) values.set(result.fillValue, result);
  }

  const ranked = [...values.values()].sort((left, right) => right.confidence - left.confidence);
  const bestPlain = valid
    .filter((candidate) => candidate.kind === 'plain')
    .sort((left, right) => right.confidence - left.confidence)[0];
  const bestArithmetic = valid
    .filter((candidate) => candidate.kind === 'arithmetic')
    .sort((left, right) => right.confidence - left.confidence)[0];
  const preferArithmetic = bestArithmetic !== undefined && (
    bestPlain === undefined ||
    bestPlain.confidence - bestArithmetic.confidence <=
      ARITHMETIC_CONFIDENCE_DEFICIT + CONFIDENCE_EPSILON
  );
  const winner = preferArithmetic ? bestArithmetic : ranked[0];
  if (winner === undefined) return undefined;

  const belowThreshold = !canAutoFill(winner, autoFillThreshold);
  const weakColumns = winner.weakest !== undefined && winner.weakest < WEAKEST_CHARACTER_FLOOR;
  // A digits-only projection can be just the operands. A confident mixed string is a competing answer.
  const conflicting = winner.kind === 'arithmetic'
    ? valid.some(other => other.mode === 'alphanumeric' && canAutoFill(other, autoFillThreshold)
        && /[A-Za-z]/.test(other.fillValue) && /[0-9]/.test(other.fillValue))
    : ranked.length > 1 && winner.confidence - ranked[1].confidence + CONFIDENCE_EPSILON < ARITHMETIC_CONFIDENCE_DEFICIT;
  const safe = !winner.requiresConfirmation && !belowThreshold && !weakColumns && !conflicting
    && (winner.kind !== 'arithmetic' || preferArithmetic);
  return { candidate: winner, safe, belowThreshold, conflicting };
}
