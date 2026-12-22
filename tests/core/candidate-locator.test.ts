import { describe, expect, it } from 'vitest';

import { evaluateLocation, locatePage, type LocatorInput } from '../../src/core/candidate-locator';
import type { CandidateSnapshot } from '../../src/core/candidate-scorer';

function snapshot(overrides: Partial<CandidateSnapshot> = {}): CandidateSnapshot {
  return {
    attrText: '',
    nearbyText: '',
    width: 120,
    height: 40,
    inForm: false,
    nearShortInput: false,
    ...overrides,
  };
}

function input(overrides: Partial<CandidateSnapshot> = {}, bound = false): LocatorInput {
  return { bound, candidate: snapshot(overrides) };
}

describe('evaluateLocation', () => {
  it('lets the user binding outrank every automatic signal', () => {
    const verdict = evaluateLocation(input({ attrText: 'site logo', inForm: false }, true));
    expect(verdict.tier).toBe('bound');
    expect(verdict.eligible).toBe(true);
  });

  it('never selects an image on size alone', () => {
    // This is the case the old additive score got wrong: a captcha-shaped logo is still a logo.
    const verdict = evaluateLocation(input());
    expect(verdict.eligible).toBe(false);
    expect(verdict.reasons.join(' ')).toMatch(/size alone/i);
  });

  it('treats a negative word as direct evidence against', () => {
    const verdict = evaluateLocation(input({ attrText: 'company logo', nearbyText: 'captcha', inForm: true, nearShortInput: true }));
    expect(verdict.tier).toBe('none');
    expect(verdict.eligible).toBe(false);
  });

  it('needs wording plus structure for the strongest automatic tier and refuses bare structure', () => {
    expect(evaluateLocation(input({ attrText: 'captcha image', inForm: true })).tier).toBe('semantic-structural');
    expect(evaluateLocation(input({ attrText: 'captcha image' })).tier).toBe('semantic');
    expect(evaluateLocation(input({ inForm: true, nearShortInput: true }))).toMatchObject({ tier: 'structural', eligible: false });
    expect(evaluateLocation(input({ attrText: 'captcha', width: 520, height: 280, inForm: true, nearShortInput: true }))).toMatchObject({ tier: 'none', eligible: false });
    // One structural signal is not a tier; a form without a short input could be a newsletter.
    expect(evaluateLocation(input({ inForm: true })).eligible).toBe(false);
    expect(evaluateLocation(input({ nearShortInput: true })).eligible).toBe(false);
  });

  it('reads Chinese wording the same way as English', () => {
    expect(evaluateLocation(input({ nearbyText: '请输入验证码' })).tier).toBe('semantic');
    expect(evaluateLocation(input({ attrText: '校验码图片' })).tier).toBe('semantic');
  });
});

describe('locatePage', () => {
  it('picks the single strongest image', () => {
    const page = locatePage([
      { item: 'logo', input: input({ attrText: 'logo', inForm: true, nearShortInput: true }) },
      { item: 'captcha', input: input({ attrText: 'captcha', inForm: true }) },
      { item: 'plain', input: input() },
    ]);
    expect(page.winner).toBe('captcha');
    expect(page.tier).toBe('semantic-structural');
  });

  it('breaks a same-tier tie by wording specificity, then document order', () => {
    // A page with two captcha-shaped images still has one answer: the one carrying more evidence.
    const specific = locatePage([
      { item: 'weak', input: input({ attrText: 'captcha' }) },
      { item: 'strong', input: input({ attrText: 'captcha', nearbyText: 'verification code' }) },
    ]);
    expect(specific.winner).toBe('strong');
    expect(specific.tied).toEqual(['strong', 'weak']);

    const equal = locatePage([
      { item: 'first', input: input({ attrText: 'captcha' }) },
      { item: 'second', input: input({ attrText: 'captcha' }) },
    ]);
    expect(equal.winner).toBe('first');
    expect(equal.tied).toEqual(['first', 'second']);
  });

  it('ignores a weaker tie below the winning tier', () => {
    const page = locatePage([
      { item: 'strong', input: input({ attrText: 'captcha', inForm: true }) },
      { item: 'weak-a', input: input({ inForm: true, nearShortInput: true }) },
      { item: 'weak-b', input: input({ inForm: true, nearShortInput: true }) },
    ]);
    expect(page.winner).toBe('strong');
    expect(page.tied).toEqual(['strong']);
  });

  it('reports an empty page as no location rather than as a failure', () => {
    const page = locatePage([{ item: 'plain', input: input() }]);
    expect(page.winner).toBeNull();
    expect(page.tier).toBe('none');
    expect(page.tied).toEqual([]);
  });

  it('sends a bound image through even when nothing else on the page qualifies', () => {
    const page = locatePage([
      { item: 'bound', input: input({}, true) },
      { item: 'other', input: input({ attrText: 'captcha' }) },
    ]);
    expect(page.winner).toBe('bound');
    expect(page.tier).toBe('bound');
  });
});
