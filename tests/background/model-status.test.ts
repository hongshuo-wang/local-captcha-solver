import { describe, expect, it, vi } from 'vitest';

import { createModelStatusStore, type ModelLog } from '../../src/background/model-status';

describe('ModelStatusStore', () => {
  it('starts loading with no progress completed', () => {
    const store = createModelStatusStore(() => 1000);

    expect(store.snapshot()).toMatchObject({
      status: 'loading',
      progress: 0,
      message: expect.any(String),
      logs: [],
    });
  });

  it('publishes warmup transitions and records only an unhealthy startup', () => {
    let now = 1000;
    const store = createModelStatusStore(() => now);
    const listener = vi.fn();
    store.subscribe(listener);

    store.beginWarmup();
    expect(store.snapshot()).toMatchObject({ status: 'loading', progress: 50 });
    now = 1100;
    store.warmupReady();

    expect(store.snapshot()).toMatchObject({ status: 'ready', progress: 100, lastReadyAt: 1100 });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.snapshot().logs).toEqual([]);

    now = 1200;
    store.beginWarmup();
    now = 1300;
    store.warmupFailed('internal stack trace and file path');
    expect(store.snapshot()).toMatchObject({
      status: 'error',
      progress: 0,
      lastError: expect.any(String),
    });
    expect(store.snapshot().logs.at(-1)).toMatchObject({ kind: 'warmup', outcome: 'failure' });
    expect(store.snapshot().logs.at(-1)?.message).not.toContain('internal stack trace');
  });

  it('exposes warmup timing on the snapshot without logging a healthy startup', () => {
    let now = 1000;
    const store = createModelStatusStore(() => now);

    expect(store.snapshot().warmupStartedAt).toBeUndefined();
    store.beginWarmup();
    expect(store.snapshot().warmupStartedAt).toBe(1000);

    now = 1420;
    store.warmupReady();
    expect(store.snapshot()).toMatchObject({ status: 'ready', lastReadyAt: 1420, warmupStartedAt: 1000 });
    expect(store.snapshot().logs).toEqual([]);

    // A later explicit warmup restarts the measurement.
    now = 2000;
    store.beginWarmup();
    expect(store.snapshot().warmupStartedAt).toBe(2000);
  });

  it('returns frozen snapshots, log arrays, and log records', () => {
    const store = createModelStatusStore(() => 1000);
    store.warmupReady();
    const snapshot = store.snapshot();

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.logs)).toBe(true);
    expect(Object.isFrozen(snapshot.logs[0])).toBe(true);
    expect(() => (snapshot as { message: string }).message = 'changed').toThrow(TypeError);
    expect(() => (snapshot.logs as unknown as { push(value: unknown): void }).push({})).toThrow(TypeError);
  });

  it('does not let one subscriber change the snapshot observed by another', () => {
    const store = createModelStatusStore(() => 1000);
    const second = vi.fn();
    store.subscribe((snapshot) => {
      expect(() => (snapshot as { message: string }).message = 'changed').toThrow(TypeError);
      expect(() => (snapshot.logs as unknown as { push(value: unknown): void }).push({})).toThrow(TypeError);
    });
    store.subscribe(second);

    store.beginWarmup();

    expect(second).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.not.stringMatching('changed'),
      logs: [],
    }));
  });

  it('stops notifying a subscriber after unsubscribe', () => {
    const store = createModelStatusStore(() => 1000);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.beginWarmup();
    unsubscribe();
    store.warmupReady();

    expect(listener).toHaveBeenCalledOnce();
  });

  it('retains only the most recent 50 user-facing records', () => {
    let now = 1;
    const store = createModelStatusStore(() => now++);
    for (let index = 0; index < 65; index += 1) store.recognitionStarted();

    const logs = store.snapshot().logs;
    expect(logs).toHaveLength(50);
    expect(logs[0]?.at).toBe(16);
    expect(logs.at(-1)?.at).toBe(65);
  });

  it('records bounded recognition text and actionable errors', () => {
    const store = createModelStatusStore(() => 1000);
    store.recognitionStarted();
    store.recognitionSucceeded(42, 0.93, { site: 'portal.example.test', recognizedText: '12+7=?' });
    store.recognitionFailed('captcha text SECRET123 was rejected', 55, false);

    const logs = store.snapshot().logs;
    expect(logs).toHaveLength(3);
    expect(logs[1]).toMatchObject({ kind: 'recognition', outcome: 'success', durationMs: 42, site: 'portal.example.test', recognizedText: '12+7=?' });
    expect(logs[1]?.message).toBe('本地识别完成');
    expect(logs[2]).toMatchObject({ kind: 'recognition', outcome: 'failure', durationMs: 55 });
    expect(logs[2]?.error).toContain('SECRET123');
  });

  it('marks the model unavailable when recognition reports that category', () => {
    const store = createModelStatusStore(() => 1000);
    store.recognitionFailed('model details', 10, true);

    expect(store.snapshot()).toMatchObject({ status: 'error', progress: 0 });
  });

  it('records workflow outcomes with sanitized diagnostic context', () => {
    const store = createModelStatusStore(() => 1000);
    store.workflowCompleted('filled');
    store.workflowCompleted({
      outcome: 'confirmation', site: 'portal.example.test', trigger: 'automatic', candidateId: 'image-2', recognizedText: '8642', fillValue: '8642', confidence: 0.91, match: 'ambiguous', reason: 'ambiguous_field',
      source: 'widget.png?token=SECRET', sourceHost: 'cdn.example.test', score: 75,
      attrMatch: 'challenge', attrText: 'challenge-icon'.repeat(30), nearbyMatch: '请输入验证码',
      scoreReasons: 'captcha or verification attribute | compact captcha-like dimensions',
      inForm: true, nearShortInput: false, frameSite: 'challenges.cloudflare.com', frameId: 3,
    });
    store.workflowCompleted('copied');
    expect(store.snapshot().logs).toEqual([
      expect.objectContaining({ kind: 'workflow', outcome: 'success', message: '已填入验证码' }),
      expect.objectContaining({
        kind: 'workflow', outcome: 'success', message: '识别完成，等待确认', site: 'portal.example.test', candidateId: 'image-2', recognizedText: '8642',
        source: 'widget.png', sourceHost: 'cdn.example.test', score: 75, attrMatch: 'challenge',
        nearbyMatch: '验证码',
        scoreReasons: 'captcha or verification attribute | compact captcha-like dimensions',
        inForm: true, frameSite: 'challenges.cloudflare.com', frameId: 3,
      }),
      expect.objectContaining({ kind: 'workflow', outcome: 'success', message: '识别完成，已复制结果' }),
    ]);
    expect(store.snapshot().logs[1]).not.toHaveProperty('attrText');
    expect(JSON.stringify(store.snapshot())).not.toContain('SECRET');
    expect(store.snapshot().logs[1]).not.toHaveProperty('nearShortInput');
  });

  it('drops raw page context and sensitive errors from stored and restored diagnostics', async () => {
    const page = { attrText: 'challenge SECRET', attrMatch: 'challenge SECRET', nearbyMatch: 'SECRET 验证码',
      sourceHost: 'https://cdn.example.test/image?token=SECRET', error: 'Cookie: SECRET' };
    const write = vi.fn(async (_value: unknown) => undefined);
    const store = createModelStatusStore(() => 1000, { write, read: async () => ({ version: 1, logs: [
      { at: 1, kind: 'workflow', outcome: 'skipped', message: 'old', ...page },
    ] }) });
    await store.hydrate();
    store.workflowCompleted({ outcome: 'skipped', ...page });
    store.recognitionFailed('failed https://example.test/private?key=SECRET', 1, true);
    await store.flush();
    for (const row of store.snapshot().logs.slice(0, 2)) {
      expect(row).toMatchObject({ attrMatch: 'challenge', nearbyMatch: '验证码', sourceHost: 'cdn.example.test' });
    }
    expect(JSON.stringify([store.snapshot(), write.mock.calls])).not.toContain('SECRET');
  });

  it('sanitizes and records persistent numerical slider diagnostics without page data', async () => {
    const write = vi.fn(async (_value: { version: 1; logs: readonly ModelLog[] }) => undefined);
    const store = createModelStatusStore(() => 1000, { read: vi.fn(async () => undefined), write });
    const activity = {
      state: 'failed' as const,
      trigger: 'automatic' as const,
      site: 'https://chat.z.ai/auth?token=SECRET',
      provider: 'aliyun' as const,
      attemptId: 'a31f950c-4',
      challengeId: 'a31f950c',
      phase: 'outcome' as const,
      imageSource: 'paired-background' as const,
      localizationMethod: 'reference-difference' as const,
      localizationScore: 72.5,
      confidenceThreshold: .68,
      alternativeImageSource: 'viewport' as const,
      alternativeConfidence: .61,
      confidence: .72,
      reason: 'challenge-rejected',
      durationMs: 812.4,
      gapX: 184.25,
      gapY: 31,
      pressedTarget: 'div.vc-captcha-verify>div.captcha-slider',
      midPieceOffsetX: 90,
      midHandleX: 96,
      actualHandleX: 190,
      handleMovedX: 170,
      pieceOffsetX: 7.5,
      desiredPieceOffsetX: 184.25,
      actualPieceOffsetX: 184,
      pieceErrorX: .25,
      correctionX: 1,
      imageWidth: 300,
      imageHeight: 180,
      trackWidth: 300,
      handleWidth: 40,
      scaleX: 2,
      scaleY: 2,
      startX: 20,
      requestedEndX: 196.75,
      endX: 196.75,
      releaseX: 196.75,
      plannedDragX: 176.75,
      finalDragX: 176.75,
      outcomeSequence: 'pending>failure',
      interruptedAt: 'during-drag' as const,
      interruptedBy: 'pointerdown' as const,
      interruptedMsAgo: 40,
      backgroundDataUrl: 'data:image/png;base64,SECRET',
      pageText: 'SECRET PAGE CONTENT',
    };

    store.sliderCompleted(activity);

    expect(store.snapshot().logs).toEqual([expect.objectContaining({
      kind: 'slider',
      outcome: 'failure',
      message: '滑块验证未通过',
      site: 'chat.z.ai',
      trigger: 'automatic',
      sliderState: 'failed',
      provider: 'aliyun',
      attemptId: 'a31f950c-4',
      challengeId: 'a31f950c',
      phase: 'outcome',
      imageSource: 'paired-background',
      localizationMethod: 'reference-difference',
      confidenceThreshold: .68,
      alternativeImageSource: 'viewport',
      alternativeConfidence: .61,
      confidence: .72,
      durationMs: 812.4,
      gapX: 184.25,
      desiredPieceOffsetX: 184.25,
      pressedTarget: 'div.vc-captcha-verify>div.captcha-slider',
      handleMovedX: 170,
      actualPieceOffsetX: 184,
      pieceErrorX: .25,
      correctionX: 1,
      requestedEndX: 196.75,
      releaseX: 196.75,
      plannedDragX: 176.75,
      finalDragX: 176.75,
      outcomeSequence: 'pending>failure',
      interruptedAt: 'during-drag',
      interruptedBy: 'pointerdown',
      interruptedMsAgo: 40,
    })]);
    await vi.waitFor(() => expect(write).toHaveBeenCalled());
    const persisted = JSON.stringify(write.mock.calls.at(-1)?.[0]);
    expect(persisted).not.toContain('SECRET');
    expect(persisted).not.toContain('backgroundDataUrl');
    expect(persisted).not.toContain('pageText');
  });

  it('hydrates, caps, persists, and clears local diagnostic records', async () => {
    const write = vi.fn(async (_value: { version: 1; logs: readonly ModelLog[] }) => undefined);
    const read = vi.fn(async () => ({ version: 1, logs: [
      { at: 850, kind: 'slider', outcome: 'failure', message: '滑块定位置信度不足', site: 'saved.example/path?token=ignored', trigger: 'manual', sliderState: 'low-confidence', provider: 'geetest', gapX: 175, releaseX: Number.POSITIVE_INFINITY },
      { at: 900, kind: 'workflow', outcome: 'success', message: '旧记录', site: 'saved.example' },
    ] }));
    const store = createModelStatusStore(() => 1000, { read, write });

    await store.hydrate();
    expect(store.snapshot().logs).toEqual([
      expect.objectContaining({ kind: 'slider', site: 'saved.example', trigger: 'manual', sliderState: 'low-confidence', provider: 'geetest', gapX: 175 }),
      expect.objectContaining({ message: '旧记录', site: 'saved.example' }),
    ]);
    expect(store.snapshot().logs[0]).not.toHaveProperty('releaseX');
    store.workflowCompleted({ outcome: 'skipped', reason: 'below_threshold', score: 54 });
    await vi.waitFor(() => expect(write).toHaveBeenCalled());
    expect(write.mock.calls.at(-1)?.[0]).toMatchObject({ version: 1, logs: expect.arrayContaining([expect.objectContaining({ reason: 'below_threshold', score: 54 })]) });

    store.clearLogs();
    expect(store.snapshot().logs).toEqual([]);
    await vi.waitFor(() => expect(write.mock.calls.at(-1)?.[0]).toEqual({ version: 1, logs: [] }));
  });

  it('preserves sanitized binding steps across storage hydration and freezes their target metadata', async () => {
    let stored: unknown;
    const persistence = { read: async () => stored, write: vi.fn(async (value: unknown) => { stored = value; }) };
    const store = createModelStatusStore(() => 1000, persistence);
    store.bindingRecorded({
      attemptId: 'abc123-def456', kind: 'slider', step: 'handle', event: 'selected', tag: 'button',
      attributes: ['id', 'class'], strategy: 'id', closestMatchCount: 1,
    }, 'https://example.test/login?token=SECRET');
    await vi.waitFor(() => expect(persistence.write).toHaveBeenCalledOnce());
    const hydrated = createModelStatusStore(() => 2000, persistence);
    await hydrated.hydrate();
    expect(hydrated.snapshot().logs).toEqual(store.snapshot().logs);
    expect(hydrated.snapshot().logs[0]).toMatchObject({ kind: 'binding', site: 'example.test', binding: { kind: 'slider', step: 'handle', strategy: 'id' } });
    const binding = hydrated.snapshot().logs[0]!.binding!;
    expect(Object.isFrozen(binding)).toBe(true);
    expect(Object.isFrozen(binding.attributes)).toBe(true);
    expect(JSON.stringify(stored)).not.toContain('SECRET');
    hydrated.clearLogs();
    await vi.waitFor(() => expect(stored).toEqual({ version: 1, logs: [] }));
  });

  it('restores history before persisting activity arriving during startup', async () => {
    let restore: (value: unknown) => void = () => undefined;
    let stored: unknown;
    const read = new Promise<unknown>((resolve) => { restore = resolve; });
    const write = vi.fn(async (value: unknown) => { stored = value; });
    const store = createModelStatusStore(() => 1000, { read: () => read, write });
    void store.hydrate();
    store.workflowCompleted({ outcome: 'failed', reason: 'no_candidate' });
    expect(write).not.toHaveBeenCalled();
    restore({ version: 1, logs: [{ at: 900, kind: 'workflow', outcome: 'failure', message: 'saved failure' }] });
    await expect(store.flush()).resolves.toBe(true);
    expect(stored).toMatchObject({ logs: [expect.objectContaining({ at: 900 }), expect.objectContaining({ reason: 'no_candidate' })] });
    const restarted = createModelStatusStore(() => 2000, { read: async () => stored, write });
    await restarted.hydrate();
    expect(restarted.snapshot().logs).toEqual(store.snapshot().logs);
  });

  it('keeps a clear requested during startup after restoration and restart', async () => {
    let restore: (value: unknown) => void = () => undefined;
    let stored: unknown;
    const read = new Promise<unknown>((resolve) => { restore = resolve; });
    const write = vi.fn(async (value: unknown) => { stored = value; });
    const store = createModelStatusStore(() => 1000, { read: () => read, write });
    store.workflowCompleted('filled');
    store.clearLogs();
    restore({ version: 1, logs: [{ at: 900, kind: 'workflow', outcome: 'success', message: 'old' }] });
    await expect(store.flush()).resolves.toBe(true);
    expect(stored).toEqual({ version: 1, logs: [] });
    const restarted = createModelStatusStore(() => 2000, { read: async () => stored, write });
    await restarted.hydrate();
    expect(restarted.snapshot().logs).toEqual([]);
  });

  it('waits for activity queued while a flush is writing', async () => {
    const releases: (() => void)[] = [];
    const write = vi.fn(() => new Promise<void>((resolve) => { releases.push(resolve); }));
    const store = createModelStatusStore(() => 1000, { read: async () => undefined, write });
    store.workflowCompleted('failed');
    let finished = false;
    const flushed = store.flush().then((result) => { finished = true; return result; });
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    store.workflowCompleted('filled');
    releases[0]!();
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(finished).toBe(false);
    releases[1]!();
    await expect(flushed).resolves.toBe(true);
  });

  it('reports write failure, retries once, and keeps the current records available', async () => {
    const write = vi.fn(async (): Promise<void> => { throw new Error('quota'); });
    const store = createModelStatusStore(() => 1000, { read: async () => undefined, write });
    store.workflowCompleted({ outcome: 'failed', reason: 'no_candidate' });
    await expect(store.flush()).resolves.toBe(false);
    expect(write).toHaveBeenCalledTimes(2);
    expect(store.snapshot()).toMatchObject({ diagnosticStorage: 'error', logs: [expect.objectContaining({ reason: 'no_candidate' })] });
    write.mockResolvedValue(undefined);
    store.workflowCompleted('filled');
    await expect(store.flush()).resolves.toBe(true);
    expect(store.snapshot().diagnosticStorage).toBe('ready');
  });

  it('does not overwrite unread history after a storage read failure', async () => {
    const write = vi.fn(async () => undefined);
    const store = createModelStatusStore(() => 1000, { read: async () => { throw new Error('unavailable'); }, write });
    store.workflowCompleted('failed');
    await expect(store.flush()).resolves.toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(store.snapshot()).toMatchObject({ diagnosticStorage: 'error', logs: [expect.objectContaining({ outcome: 'failure' })] });
  });
});


describe('locator tier diagnostics', () => {
  it('keeps a known evidence tier and drops an unknown one', () => {
    const store = createModelStatusStore(() => 1);
    store.workflowCompleted({ outcome: 'skipped', tier: 'semantic', reason: 'no_evidence' });
    store.workflowCompleted({ outcome: 'skipped', tier: 'made-up' as never, reason: 'no_evidence' });
    const [kept, dropped] = store.snapshot().logs;
    expect(kept).toMatchObject({ tier: 'semantic' });
    expect(dropped).not.toHaveProperty('tier');
  });
});
