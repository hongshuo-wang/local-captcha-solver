import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearSliderStatus, clearWorkflowStatus, showRecognizing, showSliderStatus, showWorkflowStatus } from '../../src/content/status-ui';

const host = () => document.querySelector<HTMLElement>('[data-local-captcha-status]');
const shadow = () => host()?.shadowRoot;

afterEach(() => { clearWorkflowStatus(); clearSliderStatus(); vi.useRealTimers(); });

describe('status UI', () => {
  it('isolates an accessible live region and keeps ambiguous states until dismissed', async () => {
    vi.useFakeTimers();
    showWorkflowStatus({ state: 'ambiguous_image', candidateIds: ['a', 'b'] });
    expect(host()?.style.pointerEvents).toBe('none');
    expect(shadow()?.querySelector('[role="status"]')?.getAttribute('aria-live')).toBe('polite');
    expect(shadow()?.textContent).toContain('找到多个匹配的验证码图片');
    await vi.advanceTimersByTimeAsync(4000);
    expect(host()).not.toBeNull();
  });

  it('anchors an actionable result and keeps it until the user acts', async () => {
    vi.useFakeTimers();
    const field = document.createElement('input');
    document.body.append(field);
    vi.spyOn(field, 'getBoundingClientRect').mockReturnValue({ left: 40, top: 60, right: 180, bottom: 96, width: 140, height: 36, x: 40, y: 60, toJSON: () => ({}) });
    const onConfirm = vi.fn();
    showWorkflowStatus({ state: 'needs_confirmation', candidateId: 'image-1', displayText: 'A8K2', fillValue: 'A8K2', fieldIds: ['field-1'] }, field, onConfirm);
    expect(shadow()?.textContent).toContain('A8K2');
    expect(shadow()?.textContent).toContain('填入');
    expect(Number.parseInt(host()?.style.left ?? '0', 10)).toBeGreaterThanOrEqual(12);
    await vi.advanceTimersByTimeAsync(20000);
    expect(host()).not.toBeNull();
    (shadow()?.querySelector('button.action') as HTMLButtonElement).click();
    await Promise.resolve();
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('keeps the confirmation panel from covering the captcha image', () => {
    const field = document.createElement('input');
    const captcha = document.createElement('img');
    document.body.append(field, captcha);
    vi.spyOn(field, 'getBoundingClientRect').mockReturnValue({ left: 40, top: 60, right: 180, bottom: 96, width: 140, height: 36, x: 40, y: 60, toJSON: () => ({}) });
    vi.spyOn(captcha, 'getBoundingClientRect').mockReturnValue({ left: 190, top: 40, right: 310, bottom: 100, width: 120, height: 60, x: 190, y: 40, toJSON: () => ({}) });
    const panelBounds = () => {
      const left = Number.parseInt(host()?.style.left ?? '0', 10);
      const top = Number.parseInt(host()?.style.top ?? '0', 10);
      return { left, top, right: left + 336, bottom: top + 112 };
    };
    showWorkflowStatus({ state: 'needs_confirmation', candidateId: 'image-1', displayText: 'A8K2', fillValue: 'A8K2', fieldIds: ['field-1'] }, field, { avoid: captcha });
    const positioned = panelBounds();
    expect(positioned.left < 310 && positioned.right > 190 && positioned.top < 100 && positioned.bottom > 40).toBe(false);
    showWorkflowStatus({ state: 'needs_confirmation', candidateId: 'image-1', displayText: 'A8K2', fillValue: 'A8K2', fieldIds: ['field-1'] }, field);
    expect(panelBounds().left).toBe(190);
  });

  it('distinguishes model preparation from recognition and keeps running state visible', async () => {
    vi.useFakeTimers();
    showRecognizing(undefined, 'preparing');
    await vi.advanceTimersByTimeAsync(10000);
    expect(shadow()?.textContent).toContain('正在准备本地模型');
    showRecognizing();
    expect(shadow()?.textContent).toContain('正在识别验证码');
  });

  it('shows recognized value and automatic copy outcome without persisting text elsewhere', () => {
    showWorkflowStatus({ state: 'no_field', candidateId: 'image-1', displayText: 'A8K2', fillValue: 'A8K2' }, undefined, { copyOutcome: 'copied' });
    expect(shadow()?.querySelector('.message')?.textContent).toBe('已复制');
    expect(shadow()?.textContent).toContain('A8K2');
    expect(host()?.dataset.presentation).toBe('toast');
  });

  it('keeps raw confidence out of normal confirmation UI', () => {
    showWorkflowStatus({ state: 'needs_confirmation', candidateId: 'image-1', displayText: 'A8K2', fillValue: 'A8K2', confidence: .923, fieldIds: ['field-1'] });
    expect(shadow()?.textContent).toContain('A8K2');
    expect(shadow()?.textContent).not.toContain('92.3%');
    expect(shadow()?.textContent).not.toContain('置信度');
  });

  it('runs dismiss callbacks from the close control', () => {
    const onDismiss = vi.fn();
    showWorkflowStatus({ state: 'recognition_failed', candidateId: 'image-1' }, undefined, { onDismiss });
    (shadow()?.querySelector('.close') as HTMLButtonElement).click();
    expect(onDismiss).toHaveBeenCalledOnce();
    expect(host()).toBeNull();
  });

  it('shows slider takeover progress and replaces it with a short completion toast', async () => {
    vi.useFakeTimers();
    showSliderStatus({ state: 'running' });
    await vi.advanceTimersByTimeAsync(299);
    expect(host()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(shadow()?.textContent).toContain('正在拖动…');
    expect(host()?.dataset.presentation).toBe('toast');
    expect(shadow()?.querySelector('[data-status-kind="slider"]')?.getAttribute('data-non-interactive')).toBe('true');
    expect((shadow()?.querySelector('.close') as HTMLButtonElement).hidden).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(host()).not.toBeNull();

    showSliderStatus({ state: 'success', confidence: .82 });
    expect(shadow()?.textContent).toContain('滑块已自动完成');
    await vi.advanceTimersByTimeAsync(2400);
    expect(host()).toBeNull();
  });

  it('keeps a widget notice through page mutations and retires one whose target is gone', async () => {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    showSliderStatus({ state: 'success' });
    document.body.append(document.createElement('div'));
    await settle();
    expect(host()).not.toBeNull();
    expect(shadow()?.textContent).toContain('滑块已自动完成');
    clearSliderStatus();

    const field = document.createElement('input');
    document.body.append(field);
    showWorkflowStatus({ state: 'filled', candidateId: 'c', fieldId: 'f', displayText: '1234', fillValue: '1234' }, field);
    field.remove();
    await settle();
    expect(host()).toBeNull();
  });

  it('clears workflow and slider feedback independently', async () => {
    vi.useFakeTimers();
    showSliderStatus({ state: 'running' });
    clearWorkflowStatus();
    await vi.advanceTimersByTimeAsync(300);
    expect(shadow()?.textContent).toContain('正在拖动…');
    clearSliderStatus();
    expect(host()).toBeNull();

    showWorkflowStatus({ state: 'recognition_failed', candidateId: 'image-1' });
    clearSliderStatus();
    expect(shadow()?.textContent).toContain('验证码识别失败');
  });

  it('explains when uncertain slider location prevents a drag', () => {
    showSliderStatus({ state: 'low-confidence', confidence: .41 });
    expect(shadow()?.querySelector('.message')?.textContent).toBe('请手动完成');
  });

  it('highlights the current slider without intercepting user input', () => {
    const challenge = document.createElement('div');
    challenge.dataset.sliderCaptcha = 'true';
    const image = document.createElement('img');
    image.dataset.sliderImage = 'true';
    const track = document.createElement('div');
    track.dataset.sliderTrack = 'true';
    const handle = document.createElement('button');
    handle.dataset.sliderHandle = 'true';
    challenge.append(image, track, handle);
    document.body.append(challenge);
    image.getBoundingClientRect = () => ({ left: 40, top: 20, right: 300, bottom: 120, width: 260, height: 100, x: 40, y: 20, toJSON: () => ({}) });
    track.getBoundingClientRect = () => ({ left: 40, top: 130, right: 300, bottom: 170, width: 260, height: 40, x: 40, y: 130, toJSON: () => ({}) });
    handle.getBoundingClientRect = () => ({ left: 80, top: 120, right: 132, bottom: 172, width: 52, height: 52, x: 80, y: 120, toJSON: () => ({}) });

    showSliderStatus({ state: 'user-active' });

    expect(shadow()?.textContent).toContain('已暂停自动拖动');
    expect(shadow()?.textContent).toContain('停止操作后会继续检测滑块');
    expect(host()?.dataset.presentation).toBe('panel');
    expect(host()?.style.pointerEvents).toBe('none');
    expect(shadow()?.querySelector('[data-status-kind="slider-user-active"]')).not.toBeNull();
    expect(shadow()?.querySelector('.slider-highlight')).not.toBeNull();
    expect(parseInt(host()!.style.left) >= 300 || parseInt(host()!.style.top) >= 170).toBe(true);

    clearSliderStatus();
    expect(host()).toBeNull();
  });
  it('keeps successful results beside their input and removes the brief highlight', async () => {
    vi.useFakeTimers();
    const field = document.createElement('input');
    document.body.append(field);
    vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(50, 100, 150, 40));
    showWorkflowStatus({ state: 'filled', candidateId: 'image-1', displayText: '14975', fillValue: '14975', fieldId: 'field-1' }, field);
    expect(host()?.style.left).toBe('210px');
    expect(host()?.style.top).toBe('100px');
    expect(shadow()?.querySelector('.target-highlight')).not.toBeNull();
    expect(shadow()?.querySelector('.result-value')?.textContent).toBe('14975');
    await vi.advanceTimersByTimeAsync(1499);
    expect(host()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(host()).toBeNull();
    showWorkflowStatus({ state: 'needs_confirmation', candidateId: 'i', displayText: '14975', fillValue: '14975', fieldIds: ['f'] }, field);
    expect(shadow()?.querySelector('.target-highlight')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1600);
    expect(shadow()?.querySelector('.target-highlight')).toBeNull();
    expect(host()).not.toBeNull();
    field.remove();
  });

  it('coalesces scroll updates and holds an action steady until the pointer leaves', async () => {
    vi.useFakeTimers();
    const field = document.createElement('input');
    const form = document.createElement('form');
    form.append(field);
    document.body.append(form);
    const rect = vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(50, 100, 150, 40));
    showWorkflowStatus({ state: 'needs_confirmation', candidateId: 'i', displayText: '2468', fillValue: '2468', fieldIds: ['f'] }, field, () => {});
    const panel = shadow()!.querySelector('.panel')!;
    rect.mockClear().mockReturnValue(new DOMRect(50, 50, 150, 40));
    for (let i = 0; i < 10; i++) form.dispatchEvent(new Event('scroll'));
    await vi.advanceTimersByTimeAsync(32);
    expect(host()?.style.top).toBe('50px');
    expect(rect.mock.calls.length).toBeLessThanOrEqual(2);
    panel.dispatchEvent(new Event('pointerenter'));
    rect.mockReturnValue(new DOMRect(50, 150, 150, 40));
    form.style.transform = 'translateY(100px)';
    await vi.advanceTimersByTimeAsync(32);
    expect(host()?.style.top).toBe('50px');
    panel.dispatchEvent(new Event('pointerleave'));
    await vi.advanceTimersByTimeAsync(32);
    expect(host()?.style.top).toBe('150px');
    form.hidden = true;
    await vi.advanceTimersByTimeAsync(32);
    expect(host()).toBeNull();
    form.remove();
  });

  it('keeps an expanded error inside the viewport while the action has focus', async () => {
    showWorkflowStatus({ state: 'recognition_failed', candidateId: 'i' }, undefined, {
      actions: [{ label: '重试', onClick: () => false, failureMessage: '输入框状态已变化' }],
    });
    const node = host()!;
    const top = node.style.top;
    const retry = shadow()!.querySelector<HTMLButtonElement>('.action')!;
    retry.focus();
    vi.spyOn(node, 'getBoundingClientRect').mockReturnValue(new DOMRect(innerWidth - 232, parseFloat(top), 300, 36));
    retry.click();
    await Promise.resolve();
    expect(node.style.left).toBe(`${innerWidth - 312}px`);
    expect(node.style.top).toBe(top);
    expect(shadow()?.activeElement).toBe(retry);
  });

  it('keeps one paused slider notice and retires it when its dialog closes', async () => {
    const dialog = document.createElement('dialog');
    dialog.open = true;
    const image = document.createElement('img');
    const handle = document.createElement('button');
    const track = document.createElement('div');
    dialog.append(image, handle, track);
    document.body.append(dialog);
    const targets = { image, handle, track };
    showSliderStatus({ state: 'user-active' }, { targets });
    const paused = host();
    expect(paused).not.toBeNull();
    showSliderStatus({ state: 'user-active' }, { targets });
    expect(host()).toBe(paused);
    dialog.open = false;
    await vi.waitFor(() => expect(host()).toBeNull());
    dialog.remove();
  });

  it('preserves the answer and actions when a fill fails', async () => {
    const onClick = vi.fn(async () => false);
    showWorkflowStatus({ state: 'needs_confirmation', candidateId: 'image-1', displayText: 'A8K2', fillValue: 'A8K2', fieldIds: ['field-1'] }, undefined, { actions: [{ label: 'Fill', kind: 'primary', onClick, failureMessage: 'Try again' }] });
    const action = shadow()?.querySelector<HTMLButtonElement>('.action')!;
    action.click();
    await vi.waitFor(() => expect(action.hasAttribute('aria-disabled')).toBe(false));
    expect(shadow()?.querySelector('.result-value')?.textContent).toBe('A8K2');
    expect(shadow()?.querySelector('.detail')?.textContent).toBe('Try again');
    expect(shadow()?.querySelector('.detail')?.matches('[hidden], .sr-only')).toBe(false);
  });

  it('keeps both actions available and shows only the latest error after a failed automatic copy', async () => {
    showWorkflowStatus({ state: 'no_field', candidateId: 'c', displayText: 'B2D8F6', fillValue: 'B2D8F6' }, undefined, {
      copyOutcome: 'failed', actions: [
        { label: '选择输入框', onClick: () => false, failureMessage: '未选择输入框' },
        { label: '复制', onClick: () => false, failureMessage: '复制失败' },
      ],
    });
    const actions = Array.from(shadow()!.querySelectorAll<HTMLButtonElement>('.action'));
    const error = () => shadow()?.querySelector('.detail:not([hidden])')?.textContent;
    expect(error()).toBe('复制失败');
    actions[0]!.click();
    await Promise.resolve();
    expect(error()).toBe('未选择输入框');
    actions[1]!.click();
    await Promise.resolve();
    expect(error()).toBe('复制失败');
    expect(actions.map(button => button.textContent)).toEqual(['选择输入框', '复制']);
    expect(shadow()?.querySelector('.result-value')?.textContent).toBe('B2D8F6');
  });

  it('updates a previous slider failure when a new drag is underway', async () => {
    vi.useFakeTimers();
    showSliderStatus({ state: 'failed' });
    showSliderStatus({ state: 'running' });
    await vi.advanceTimersByTimeAsync(300);
    expect(shadow()?.querySelector('.message')?.textContent).toBe('正在拖动…');
  });

  it('cancels delayed progress when a quick drag completes, disappears or is cleared', async () => {
    vi.useFakeTimers();
    for (const state of ['success', 'uncertain'] as const) {
      showSliderStatus({ state: 'running' });
      showSliderStatus({ state, reason: 'challenge-disappeared' }, { automatic: true });
      await vi.advanceTimersByTimeAsync(400);
      expect(host()).toBeNull();
    }
    showSliderStatus({ state: 'running' });
    clearSliderStatus();
    await vi.advanceTimersByTimeAsync(400);
    expect(host()).toBeNull();
    showSliderStatus({ state: 'uncertain', reason: 'challenge-disappeared' });
    expect(shadow()?.querySelector('.message')?.textContent).toBe('未确认验证结果');
  });

  it('protects undo from slider feedback and pauses its countdown for hover and keyboard focus', async () => {
    vi.useFakeTimers();
    showWorkflowStatus({ state: 'filled', fieldId: 'f', candidateId: 'i', previousValue: '1234', displayText: '4567', fillValue: '4567' }, undefined,
      { actions: [{ label: '撤回', onClick: () => true }] });
    const undo = shadow()!.querySelector<HTMLButtonElement>('.action')!;
    showSliderStatus({ state: 'running' });
    await vi.advanceTimersByTimeAsync(3000);
    showSliderStatus({ state: 'failed' });
    showSliderStatus({ state: 'success' }, { automatic: true });
    expect(undo.isConnected).toBe(true);
    const panel = shadow()!.querySelector('.panel')!;
    panel.dispatchEvent(new Event('pointerenter'));
    await vi.advanceTimersByTimeAsync(6000);
    undo.focus();
    panel.dispatchEvent(new Event('pointerleave'));
    await vi.advanceTimersByTimeAsync(6000);
    expect(undo.isConnected).toBe(true);
    undo.blur();
    await vi.advanceTimersByTimeAsync(1999);
    expect(undo.isConnected).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(host()).toBeNull();
  });

  it('opens settings only on click and ignores a late response after an explicit request', async () => {
    let finish!: (ok: boolean) => void;
    const openSettings = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    showSliderStatus({ state: 'permission-denied' }, { openSettings });
    expect(openSettings).not.toHaveBeenCalled();
    shadow()!.querySelector<HTMLButtonElement>('.action')!.click();
    expect(openSettings).toHaveBeenCalledOnce();
    showRecognizing();
    finish(true);
    await Promise.resolve();
    expect(shadow()?.querySelector('.message')?.textContent).toBe('正在识别验证码');
  });

});
