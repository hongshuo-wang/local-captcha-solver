import type { ModelLog } from '../background/model-status';
import type { BindingDiagnostic } from './binding-diagnostics';

interface BindingAttempt {
  attemptId: string;
  kind: BindingDiagnostic['kind'];
  result: 'saved' | 'cancelled' | 'failed' | 'insufficient';
  corrected?: boolean;
}

function terminal(step: BindingDiagnostic): boolean {
  return step.event === 'saved' || step.event === 'cancelled' || (step.event === 'failed' && step.step === 'intro');
}

/** Read the retained log in append order. A failed confirmation can still be retried. */
export function bindingAttempts(logs: readonly ModelLog[]): readonly BindingAttempt[] {
  const groups = new Map<string, BindingDiagnostic[]>();
  for (const { kind, binding } of logs) {
    if (kind !== 'binding' || !binding) continue;
    const group = groups.get(binding.attemptId);
    if (group) group.push(binding);
    else groups.set(binding.attemptId, [binding]);
  }
  return Array.from(groups, ([attemptId, steps]) => {
    const { kind, event } = steps[0];
    const last = steps.at(-1)!;
    if (steps.length === 1 && last.event === 'failed' && last.step === 'intro') {
      return { attemptId, kind, result: 'failed', corrected: false };
    }
    if (event !== 'started' || (last.event !== 'saved' && last.event !== 'cancelled')
      || steps.some((step, index) => step.kind !== kind || (index > 0 && step.event === 'started')
        || (index < steps.length - 1 && terminal(step)))) {
      return { attemptId, kind, result: 'insufficient' };
    }
    const corrected = steps.some(step => step.event === 'back' || step.event === 'rejected' || step.event === 'failed');
    return { attemptId, kind, result: last.event, corrected };
  });
}

/**
 * One site's automatic-fill confidences, read from the workflow entries that recorded the
 * result the threshold was compared against. The diagnostics view uses this to show what the
 * user's own sites actually score, so the threshold can be chosen from data instead of a guess.
 */
export interface SiteConfidenceDigest {
  readonly site: string;
  readonly samples: number;
  readonly minimum: number;
  readonly maximum: number;
  readonly latest: number;
  readonly belowThreshold: number;
}

export function siteConfidenceDigests(logs: readonly ModelLog[], threshold: number): readonly SiteConfidenceDigest[] {
  const bySite = new Map<string, { values: number[]; latest: number; latestAt: number }>();
  for (const log of logs) {
    if (log.kind !== 'workflow' || typeof log.site !== 'string' || log.site === '' || typeof log.confidence !== 'number') continue;
    const samples = bySite.get(log.site);
    if (samples === undefined) {
      bySite.set(log.site, { values: [log.confidence], latest: log.confidence, latestAt: log.at });
      continue;
    }
    samples.values.push(log.confidence);
    if (log.at >= samples.latestAt) {
      samples.latest = log.confidence;
      samples.latestAt = log.at;
    }
  }
  const digests: SiteConfidenceDigest[] = [];
  for (const [site, { values, latest }] of bySite) {
    digests.push({
      site,
      samples: values.length,
      minimum: Math.min(...values),
      maximum: Math.max(...values),
      latest,
      belowThreshold: values.filter((value) => value < threshold).length,
    });
  }
  return digests.sort((left, right) => right.samples - left.samples || left.site.localeCompare(right.site));
}
