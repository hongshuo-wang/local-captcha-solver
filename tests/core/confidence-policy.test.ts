import { describe, expect, it } from 'vitest';
import { AUTO_FILL_CONFIDENCE_DEFAULT, AUTO_FILL_CONFIDENCE_MAX_PERCENT, AUTO_FILL_CONFIDENCE_MIN_PERCENT, canAutoFill, normalizeAutoFillConfidence } from '../../src/core/confidence-policy';

const candidate = (confidence: number) => ({ kind: 'plain' as const, displayText: '123', fillValue: '123', confidence, mode: 'digits' as const });

describe('confidence policy', () => {
  it('fills at the default threshold inclusively and abstains below it', () => {
    expect(AUTO_FILL_CONFIDENCE_DEFAULT).toBe(.95);
    expect(canAutoFill(candidate(.95))).toBe(true);
    expect(canAutoFill(candidate(.9500121829))).toBe(true);
    expect(canAutoFill(candidate(.9499))).toBe(false);
    expect(canAutoFill(candidate(.85))).toBe(false);
  });

  it('honours a configured threshold inclusively', () => {
    expect(canAutoFill(candidate(.8), .8)).toBe(true);
    expect(canAutoFill(candidate(.7999), .8)).toBe(false);
    expect(canAutoFill(candidate(.99), .995)).toBe(false);
  });

  it('never permits structurally invalid or non-finite output', () => {
    expect(canAutoFill({ kind: 'invalid', reason: 'unsupported' })).toBe(false);
    expect(canAutoFill(candidate(Number.NaN))).toBe(false);
  });

  it('keeps a configured confidence on a whole percent inside the supported range', () => {
    expect(normalizeAutoFillConfidence(.94)).toBe(.94);
    expect(normalizeAutoFillConfidence(.9412)).toBe(.94);
    expect(normalizeAutoFillConfidence(.5)).toBe(AUTO_FILL_CONFIDENCE_MIN_PERCENT / 100);
    expect(normalizeAutoFillConfidence(1)).toBe(AUTO_FILL_CONFIDENCE_MAX_PERCENT / 100);
    expect(normalizeAutoFillConfidence('0.9')).toBe(AUTO_FILL_CONFIDENCE_DEFAULT);
    expect(normalizeAutoFillConfidence(Number.NaN)).toBe(AUTO_FILL_CONFIDENCE_DEFAULT);
  });
});
