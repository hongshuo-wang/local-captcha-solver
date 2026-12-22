import { describe, expect, it } from 'vitest';

import type { ModelLog } from '../../src/background/model-status';
import { bindingAttempts, siteConfidenceDigests } from '../../src/platform/diagnostic-summary';
import type { BindingDiagnostic } from '../../src/platform/binding-diagnostics';

function activity(attemptId: string, event: BindingDiagnostic['event'], step: BindingDiagnostic['step'] = 'confirm'): ModelLog {
  return { at: 1, kind: 'binding', outcome: 'success', message: '', binding: { attemptId, kind: 'text', event, step } };
}

describe('bindingAttempts', () => {
  it('separates interleaved attempts and counts retryable errors as steps', () => {
    expect(bindingAttempts([
      activity('a-1', 'started', 'image'), activity('b-2', 'started', 'image'), activity('a-1', 'failed'),
      activity('c-3', 'failed', 'intro'), activity('a-1', 'back', 'field'), activity('b-2', 'cancelled'),
      activity('a-1', 'selected', 'field'), activity('a-1', 'saved'),
    ])).toEqual([
      { attemptId: 'a-1', kind: 'text', result: 'saved', corrected: true },
      { attemptId: 'b-2', kind: 'text', result: 'cancelled', corrected: false },
      { attemptId: 'c-3', kind: 'text', result: 'failed', corrected: false },
    ]);
  });

  it('does not infer success, failure or cancellation from partial or conflicting history', () => {
    expect(bindingAttempts([
      activity('a-1', 'saved'), activity('b-2', 'started'), activity('b-2', 'failed'),
      activity('c-3', 'started'), activity('c-3', 'cancelled'), activity('c-3', 'saved'),
    ]).map(attempt => attempt.result)).toEqual(['insufficient', 'insufficient', 'insufficient']);
  });
});

function workflow(site: string | undefined, confidence: number | undefined, at: number, kind: ModelLog['kind'] = 'workflow'): ModelLog {
  return {
    at,
    kind,
    outcome: 'success',
    message: '识别完成，等待确认',
    ...(site === undefined ? {} : { site }),
    ...(confidence === undefined ? {} : { confidence }),
  };
}

describe('siteConfidenceDigests', () => {
  it('summarizes each site with its own lowest, highest, latest and below-threshold count', () => {
    expect(siteConfidenceDigests([
      workflow('a.test', .52, 1), workflow('a.test', .97, 2), workflow('a.test', .94, 3),
      workflow('b.test', .99, 4), workflow('b.test', .88, 5),
    ], .9)).toEqual([
      { site: 'a.test', samples: 3, minimum: .52, maximum: .97, latest: .94, belowThreshold: 1 },
      { site: 'b.test', samples: 2, minimum: .88, maximum: .99, latest: .88, belowThreshold: 1 },
    ]);
  });

  it('takes the newest entry as the latest value and skips other kinds, unnamed sites and missing confidences', () => {
    expect(siteConfidenceDigests([
      workflow('a.test', .6, 5), workflow('a.test', .8, 1),
      workflow('a.test', .1, 9, 'recognition'), workflow('a.test', .1, 7, 'slider'),
      workflow('a.test', undefined, 8), workflow(undefined, .7, 6), workflow('', .7, 4),
    ], .7)).toEqual([
      { site: 'a.test', samples: 2, minimum: .6, maximum: .8, latest: .6, belowThreshold: 1 },
    ]);
  });

  it('reports nothing when no workflow entry recorded a confidence', () => {
    expect(siteConfidenceDigests([workflow('a.test', .5, 1, 'recognition'), workflow('a.test', undefined, 2)], .9)).toEqual([]);
    expect(siteConfidenceDigests([], .9)).toEqual([]);
  });
});
