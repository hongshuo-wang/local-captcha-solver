import { describe, expect, it, vi } from 'vitest';
import { observeCaptchaImages } from '../../src/content/observer';
import { snapshotForImage, snapshotImages } from '../../src/content/dom-snapshot';

function captcha(id: string, extra = ''): string {
  return `<form id="${id}-form"><img id="${id}" alt="captcha" width="120" height="40"><label for="${id}-field">Answer</label><input id="${id}-field">${extra}</form>`;
}

describe('slider widget images', () => {
  const widget = '<div class="geetest_captcha"><div class="geetest_holder"><div class="geetest_btn_click">Click to verify<img id="logo" alt="GeeTest captcha" width="40" height="40"></div></div></div>';

  it('never treats a picture inside a verification widget as a text CAPTCHA', () => {
    document.body.innerHTML = widget;
    for (const image of document.querySelectorAll('img')) {
      image.getBoundingClientRect = () => ({ x: 20, y: 20, width: 40, height: 40, left: 20, top: 20, right: 60, bottom: 60, toJSON: () => ({}) });
    }
    expect(snapshotImages()).toEqual([]);
  });

  it('still describes a picture the user bound by hand inside that widget', () => {
    document.body.innerHTML = widget;
    const image = document.querySelector<HTMLImageElement>('#logo')!;
    image.getBoundingClientRect = () => ({ x: 20, y: 20, width: 40, height: 40, left: 20, top: 20, right: 60, bottom: 60, toJSON: () => ({}) });
    const described = snapshotForImage(image);
    expect(described?.candidate.element).toBe(image);
    expect(described?.candidate.candidate.attrText).toContain('GeeTest captcha');
    expect(described?.candidate.candidate.nearbyText).toContain('Click to verify');
  });

  it('keeps an ordinary image beside a slider widget', () => {
    document.body.innerHTML = `${widget}<form><img id="plain" alt="captcha" width="120" height="40"><input aria-label="captcha"></form>`;
    expect(snapshotImages().map((item) => item.element.id)).toEqual(['plain']);
  });
});

describe('captcha observer', () => {
  it('runs only the highest-scoring matching candidate', () => {
    document.body.innerHTML = `${captcha('first')}<form><img id="best" alt="captcha" width="120" height="40"><label for="best-field">Verification code</label><input id="best-field"></form>`;
    const run = vi.fn(async () => ({ state: 'recognition_failed' as const, candidateId: 'best' }));
    const observer = observeCaptchaImages({ run });
    expect(run).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledWith(document.querySelector('#best'), 'automatic');
    observer.disconnect();
  });

  it('uses document order to break equal-score ties', () => {
    document.body.innerHTML = `${captcha('first')}${captcha('second')}`;
    const run = vi.fn(async () => ({ state: 'recognition_failed' as const, candidateId: 'first' }));
    const observer = observeCaptchaImages({ run });
    expect(run).toHaveBeenCalledWith(document.querySelector('#first'), 'automatic');
    expect(run).toHaveBeenCalledOnce();
    observer.disconnect();
  });

  it('recognizes the best candidate even when no input field can be matched', () => {
    document.body.innerHTML = '<form>Verification code<img id="captcha" alt="captcha" width="120" height="40"></form>';
    const run = vi.fn(async () => ({ state: 'no_field' as const, candidateId: 'image-1', displayText: '8642', fillValue: '8642', confidence: .92 }));
    const observer = observeCaptchaImages({ run });

    expect(run).toHaveBeenCalledWith(document.querySelector('#captcha'), 'automatic');
    observer.disconnect();
  });

  it('reports one skip per image revision, with the evidence tier that was missing', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<form><img id="candidate" src="/img/widget.png" width="120" height="40"></form>';
    const run = vi.fn();
    const onSkip = vi.fn();
    const observer = observeCaptchaImages({ run }, document, { onSkip });
    expect(onSkip).toHaveBeenCalledOnce();
    expect(onSkip).toHaveBeenCalledWith(expect.objectContaining({
      tier: 'none',
      reason: 'no_evidence',
      source: 'widget.png',
      inForm: true,
      nearShortInput: false,
    }));
    // Size and a form are not evidence on their own, and the diagnostic says so.
    expect(onSkip.mock.calls[0]![0].scoreReasons).toMatch(/size alone/i);
    document.querySelector('#candidate')?.setAttribute('class', 'changed');
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(150);
    expect(onSkip).toHaveBeenCalledOnce();
    observer.disconnect();
    vi.useRealTimers();
  });

  it('retries an unchanged captcha when a field appears after a no-field result', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<form id="late-form">Verification code<img id="captcha" alt="captcha" width="120" height="40"></form>';
    const run = vi.fn(async () => ({ state: 'no_field' as const, candidateId: 'image-1', displayText: '8642', fillValue: '8642', confidence: .92 }));
    const observer = observeCaptchaImages({ run });
    await Promise.resolve();
    document.querySelector('#late-form')?.insertAdjacentHTML('beforeend', '<input aria-label="验证码">');
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(150);

    expect(run).toHaveBeenCalledTimes(2);
    observer.disconnect();
    vi.useRealTimers();
  });

  it('does not cascade to the second candidate after recognition fails', async () => {
    document.body.innerHTML = `${captcha('first')}${captcha('second')}`;
    const run = vi.fn(async () => ({ state: 'recognition_failed' as const, candidateId: 'first' }));
    const observer = observeCaptchaImages({ run });
    await Promise.resolve();
    expect(run).toHaveBeenCalledOnce();
    observer.disconnect();
  });

  it('re-evaluates when a materially stronger candidate appears later', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = captcha('first');
    const run = vi.fn(async () => ({ state: 'recognition_failed' as const, candidateId: 'candidate' }));
    const observer = observeCaptchaImages({ run });
    const wrapper = document.createElement('div');
    wrapper.innerHTML = '<form><img id="stronger" alt="captcha" width="120" height="40"><label for="stronger-field">Verification code</label><input id="stronger-field"></form>';
    document.body.append(wrapper);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenLastCalledWith(document.querySelector('#stronger'), 'automatic');
    observer.disconnect();
    vi.useRealTimers();
  });

  it('keeps a successfully filled candidate locked until its image changes', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = captcha('first');
    const run = vi.fn(async () => ({ state: 'filled' as const, candidateId: 'first', fieldId: 'field', displayText: '1', fillValue: '1' }));
    const observer = observeCaptchaImages({ run });
    await Promise.resolve();
    const wrapper = document.createElement('div');
    wrapper.innerHTML = '<form><img id="stronger" alt="captcha" width="120" height="40"><label for="stronger-field">Verification code</label><input id="stronger-field"></form>';
    document.body.append(wrapper);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledOnce();
    const first = document.querySelector('#first') as HTMLImageElement;
    first.src = 'next.png';
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledTimes(2);
    observer.disconnect();
    vi.useRealTimers();
  });

  it('ignores unrelated DOM mutations and hidden images', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = captcha('first');
    const run = vi.fn(async () => ({ state: 'recognition_failed' as const, candidateId: 'first' }));
    const observer = observeCaptchaImages({ run });
    document.body.append(document.createElement('span'));
    const hidden = document.createElement('img');
    hidden.hidden = true;
    hidden.alt = 'captcha';
    document.body.append(hidden);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledOnce();
    observer.disconnect();
    vi.useRealTimers();
  });

  it('stops scheduled work and cancels active workflow work on disconnect', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = captcha('first');
    const run = vi.fn(async () => ({ state: 'recognition_failed' as const, candidateId: 'first' }));
    const cancelAll = vi.fn();
    const observer = observeCaptchaImages({ run, cancelAll });
    (document.querySelector('#first') as HTMLImageElement).src = 'next.png';
    observer.disconnect();
    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledOnce();
    expect(cancelAll).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});
