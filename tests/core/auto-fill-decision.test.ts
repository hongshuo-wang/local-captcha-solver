import { describe, expect, it } from 'vitest';

import { selectAutoFillCandidate } from '../../src/core/auto-fill-decision';
import { AUTO_FILL_CONFIDENCE_DEFAULT, WEAKEST_CHARACTER_FLOOR } from '../../src/core/confidence-policy';
import type { OcrResult } from '../../src/core/types';

const THRESHOLD = AUTO_FILL_CONFIDENCE_DEFAULT;

describe('selectAutoFillCandidate', () => {
  it('retains the displayed arithmetic suggestion but holds competing confident values in either order', () => {
    const readings: OcrResult[] = [
      { mode: 'alphanumeric', text: '2x4', confidence: 0.99 },
      { mode: 'arithmetic', text: '2x4', confidence: THRESHOLD },
    ];
    for (const results of [readings, [...readings].reverse()]) {
      expect(selectAutoFillCandidate(results, THRESHOLD)).toMatchObject({
        candidate: { mode: 'arithmetic', fillValue: '8' }, safe: false, conflicting: true, belowThreshold: false,
      });
    }
  });

  it('compares final values, including competitors behind an agreeing reading', () => {
    const agreeing: OcrResult[] = [
      { mode: 'digits', text: '8', confidence: 0.99 },
      { mode: 'arithmetic', text: '2*4', confidence: 0.98 },
    ];
    expect(selectAutoFillCandidate(agreeing, THRESHOLD)).toMatchObject({ safe: true, conflicting: false });
    expect(selectAutoFillCandidate([
      ...agreeing, { mode: 'alphanumeric', text: 'B8', confidence: THRESHOLD },
    ], THRESHOLD)).toMatchObject({ safe: false, conflicting: true });
  });

  it('does not count the digits of an expression as a separate mixed answer', () => {
    expect(selectAutoFillCandidate([
      { mode: 'alphanumeric', text: '24', confidence: 0.99 },
      { mode: 'arithmetic', text: '2+4', confidence: 0.99 },
    ], THRESHOLD)).toMatchObject({ safe: true, conflicting: false });
  });

  it('lets one weak column veto a long reading whose mean still clears the threshold', () => {
    // Eleven confident characters lift a single 0.30 to a passing mean; the floor is what stops it.
    const readings: readonly OcrResult[] = [
      { mode: 'alphanumeric', text: 'AB12CD34EF56', confidence: 0.96, weakest: 0.30 },
    ];
    const decision = selectAutoFillCandidate(readings, THRESHOLD);
    expect(decision?.belowThreshold).toBe(false);
    expect(decision?.safe).toBe(false);
  });

  it('keeps a reading whose weakest column also clears the floor', () => {
    const readings: readonly OcrResult[] = [
      { mode: 'alphanumeric', text: 'AB12CD34EF56', confidence: 0.95, weakest: WEAKEST_CHARACTER_FLOOR + 0.2 },
    ];
    expect(selectAutoFillCandidate(readings, THRESHOLD)?.safe).toBe(true);
  });

  it('shows an arithmetic reading that already asked for confirmation without filling it', () => {
    const readings: readonly OcrResult[] = [
      { mode: 'digits', text: '7432', confidence: 0.98 },
      { mode: 'arithmetic', text: '7*3', confidence: 0.99, requiresConfirmation: true },
    ];
    const decision = selectAutoFillCandidate(readings, THRESHOLD);
    expect(decision?.candidate.kind).toBe('arithmetic');
    expect(decision?.safe).toBe(false);
  });
});
