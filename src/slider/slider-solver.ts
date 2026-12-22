import { sliderDiscoveryKey, type SliderChallengeSnapshot } from './challenge-discovery';
import { locateSliderGap, type PixelImage } from './gap-locator';
import { hostnameForPage } from '../platform/settings-store';
import { isSliderInputKind, type SliderImageSource, type SliderInputKind, type SliderInterruptCheckpoint, type SliderProvider, type SliderResultState, type SliderRunDiagnostic, type SliderRunResult, type SliderSolver } from './types';

type ContentDiscovery =
  | { state: 'ready'; challenge: SliderChallengeSnapshot; recentUserInput: boolean; pageVisible: boolean; pageFocused: boolean }
  | { state: 'activatable'; activator: { provider: SliderProvider; rect: { x: number; y: number; width: number; height: number }; explicit?: boolean }; recentUserInput: boolean; pageVisible: boolean; pageFocused: boolean }
  | { state: 'not-found' | 'ambiguous' | 'unsupported' };

export interface SliderSolverAdapter {
  settings: {
    isSliderEnabled(pageUrl: string): Promise<boolean>;
    sliderActivationForPage?(pageUrl: string): Promise<{ policy: 'known' | 'all' | 'never'; blocked: boolean }>;
    blockSliderActivation?(hostname: string): Promise<void>;
  };
  permissions: {
    contains(details: { permissions: readonly string[] }): Promise<boolean>;
  };
  tabs: {
    sendMessage(tabId: number, message: unknown, options?: { frameId: number }): Promise<unknown>;
  };
  debugger: {
    attach(target: { tabId: number }, version: string): Promise<void>;
    detach(target: { tabId: number }): Promise<void>;
    sendCommand(target: { tabId: number }, method: string, params?: Record<string, unknown>): Promise<unknown>;
  };
  decodeImage(dataUrl: string): Promise<PixelImage>;
  delay?(durationMs: number): Promise<void>;
  random?(): number;
}

interface FrameOffset {
  x: number;
  y: number;
  viewportWidth: number;
  viewportHeight: number;
}

function translateRect(rect: { x: number; y: number; width: number; height: number }, offset: FrameOffset) {
  return { ...rect, x: rect.x + offset.x, y: rect.y + offset.y };
}

function translateDiscovery(discovery: ContentDiscovery, offset: FrameOffset | undefined): ContentDiscovery {
  if (offset === undefined || (discovery.state !== 'ready' && discovery.state !== 'activatable')) return discovery;
  if (discovery.state === 'activatable') return { ...discovery, activator: { ...discovery.activator, rect: translateRect(discovery.activator.rect, offset) } };
  const challenge = discovery.challenge;
  return {
    ...discovery,
    challenge: {
      ...challenge,
      challenge: translateRect(challenge.challenge, offset),
      image: translateRect(challenge.image, offset),
      track: translateRect(challenge.track, offset),
      handle: translateRect(challenge.handle, offset),
      ...(challenge.piece === undefined ? {} : { piece: translateRect(challenge.piece, offset) }),
      viewport: { width: offset.viewportWidth, height: offset.viewportHeight, devicePixelRatio: challenge.viewport.devicePixelRatio },
    },
  };
}

const MINIMUM_CONFIDENCE = .58;
const DEFAULT_MASKED_CONFIDENCE = .68;

export interface SliderDragGeometry {
  startX: number;
  desiredPieceOffsetX: number;
  initialPieceOffsetX: number;
  trackX: number;
  trackWidth: number;
  handleWidth: number;
}

export interface SliderDragPlan {
  requestedEndX: number;
  endX: number;
  plannedDragX: number;
}

export function planSliderDrag(geometry: SliderDragGeometry): SliderDragPlan {
  const requestedEndX = geometry.startX + geometry.desiredPieceOffsetX - geometry.initialPieceOffsetX;
  const minimumEndX = geometry.trackX + geometry.handleWidth / 2;
  const maximumEndX = geometry.trackX + geometry.trackWidth - geometry.handleWidth / 2;
  const endX = Math.max(minimumEndX, Math.min(maximumEndX, requestedEndX));
  return { requestedEndX, endX, plannedDragX: endX - geometry.startX };
}

function confidenceThreshold(method: NonNullable<ReturnType<typeof locateSliderGap>>['method']): number {
  if (method === 'edge-perimeter') return MINIMUM_CONFIDENCE;
  if (method === 'reference-difference') return .62;
  if (method === 'geometry') return .7;
  if (method === 'shape') return .69;
  return DEFAULT_MASKED_CONFIDENCE;
}

function isDiscovery(value: unknown): value is ContentDiscovery {
  if (typeof value !== 'object' || value === null || typeof (value as { state?: unknown }).state !== 'string') return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.state !== 'ready' && candidate.state !== 'activatable') return true;
  if (typeof candidate.recentUserInput !== 'boolean' || typeof candidate.pageVisible !== 'boolean' || typeof candidate.pageFocused !== 'boolean') return false;
  return candidate.state === 'ready' ? typeof candidate.challenge === 'object' && candidate.challenge !== null : typeof candidate.activator === 'object' && candidate.activator !== null;
}

/** Reads the activity answer, keeping the event that caused it so a report can name the interference. */
function userActivity(value: unknown): { active: boolean; at?: number; kind?: SliderInputKind } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const candidate = value as { active?: unknown; at?: unknown; kind?: unknown };
  if (typeof candidate.active !== 'boolean') return undefined;
  return {
    active: candidate.active,
    ...(typeof candidate.at === 'number' && Number.isFinite(candidate.at) ? { at: candidate.at } : {}),
    ...(isSliderInputKind(candidate.kind) ? { kind: candidate.kind } : {}),
  };
}

/** Frame-local coordinates of a top-frame point, matching what an event inside that frame reports. */
function framePoint(point: { x: number; y: number }, offset: FrameOffset | undefined): { x: number; y: number } {
  return { x: point.x - (offset?.x ?? 0), y: point.y - (offset?.y ?? 0) };
}

/** What the content script hit at the announced press point, if it answered with one. */
function pressedTarget(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const target = (value as { target?: unknown }).target;
  return typeof target === 'string' && target.trim() !== '' ? target.slice(0, 160) : undefined;
}

/** What this frame received for the announced input, so a drifted offset cannot hide behind a silent drag. */
function deliveredInput(value: unknown): { x: number; y: number; target?: string } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const input = (value as { input?: unknown }).input;
  if (typeof input !== 'object' || input === null) return undefined;
  const candidate = input as { x?: unknown; y?: unknown; target?: unknown };
  if (typeof candidate.x !== 'number' || typeof candidate.y !== 'number' || !Number.isFinite(candidate.x) || !Number.isFinite(candidate.y)) return undefined;
  return { x: candidate.x, y: candidate.y, ...(typeof candidate.target === 'string' && candidate.target !== '' ? { target: candidate.target.slice(0, 160) } : {}) };
}

function crop(image: PixelImage, rect: { x: number; y: number; width: number; height: number }, viewport: { width: number; height: number }): { image: PixelImage; scaleX: number; scaleY: number } | undefined {
  const scaleX = image.width / viewport.width;
  const scaleY = image.height / viewport.height;
  const x = Math.max(0, Math.round(rect.x * scaleX));
  const y = Math.max(0, Math.round(rect.y * scaleY));
  const width = Math.min(image.width - x, Math.round(rect.width * scaleX));
  const height = Math.min(image.height - y, Math.round(rect.height * scaleY));
  if (width < 1 || height < 1) return undefined;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    const sourceStart = ((y + row) * image.width + x) * 4;
    data.set(image.data.subarray(sourceStart, sourceStart + width * 4), row * width * 4);
  }
  return { image: { width, height, data }, scaleX, scaleY };
}

function dragPoints(start: { x: number; y: number }, endX: number, random: () => number): Array<{ x: number; y: number }> {
  const distance = endX - start.x;
  const count = Math.max(12, Math.min(28, Math.round(Math.abs(distance) / 10)));
  const overshoot = Math.min(4, Math.max(0, distance * .015));
  const points: Array<{ x: number; y: number }> = [];
  for (let index = 0; index <= count; index += 1) {
    const progress = index / count;
    const eased = progress < .5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
    const x = start.x + distance * eased + (progress > .72 && progress < .96 ? overshoot * Math.sin((progress - .72) / .24 * Math.PI) : 0);
    const y = start.y + Math.sin(progress * Math.PI * 2) * 1.2 + (random() - .5) * .8;
    points.push({ x, y });
  }
  return points;
}

function scaledPieceMask(challenge: SliderChallengeSnapshot, scaleX: number, scaleY: number) {
  const mask = challenge.pieceMask;
  if (mask === undefined || mask.alpha.length !== mask.alphaWidth * mask.alphaHeight || mask.luminance.length !== mask.alpha.length) return undefined;
  const width = Math.max(1, Math.round(mask.width * scaleX));
  const height = Math.max(1, Math.round(mask.height * scaleY));
  const alpha = new Array<number>(width * height);
  const luminance = new Array<number>(width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const sourceX = Math.min(mask.alphaWidth - 1, Math.floor(x / width * mask.alphaWidth));
    const sourceY = Math.min(mask.alphaHeight - 1, Math.floor(y / height * mask.alphaHeight));
    alpha[y * width + x] = mask.alpha[sourceY * mask.alphaWidth + sourceX]!;
    luminance[y * width + x] = mask.luminance[sourceY * mask.alphaWidth + sourceX]!;
  }
  return { offsetY: mask.offsetY * scaleY, width, height, alpha, luminance };
}

interface SliderImageView {
  source: SliderImageSource;
  image: PixelImage;
  referenceImage?: PixelImage;
  scaleX: number;
  scaleY: number;
}

function imageSourcePriority(source: SliderImageSource): number {
  if (source === 'paired-background') return 2;
  if (source === 'background') return 1;
  return 0;
}

function locateInView(challenge: SliderChallengeSnapshot, view: SliderImageView) {
  const expectedSize = challenge.piece === undefined
    ? Math.max(challenge.handle.width, challenge.handle.height)
    : challenge.piece.height <= challenge.image.height * .75
      ? Math.max(challenge.piece.width, challenge.piece.height)
      : challenge.piece.width;
  const pieceMask = scaledPieceMask(challenge, view.scaleX, view.scaleY);
  const initialOffset = pieceOffsetX(challenge) ?? 0;
  const pieceWidth = challenge.piece?.width ?? expectedSize;
  const minimumX = view.source === 'viewport' && initialOffset >= 0 && initialOffset + pieceWidth < challenge.image.width * .6
    ? Math.max(view.image.width * .2, (initialOffset + pieceWidth * .75) * view.scaleX)
    : view.image.width * (view.referenceImage === undefined ? .2 : .18);
  const expectedY = challenge.piece !== undefined && challenge.piece.height <= challenge.image.height * .75
    ? (challenge.piece.y - challenge.image.y) * view.scaleY
    : undefined;
  const location = locateSliderGap({
    image: view.image,
    ...(view.referenceImage === undefined ? {} : { referenceImage: view.referenceImage }),
    expectedSize: expectedSize * (view.scaleX + view.scaleY) / 2,
    ...(expectedY === undefined ? {} : { expectedY }),
    minimumX,
    ...(pieceMask === undefined ? {} : { pieceMask }),
  });
  return { view, expectedSize, pieceMask, location };
}

function pieceOffsetX(challenge: SliderChallengeSnapshot): number | undefined {
  return challenge.pieceMask?.offsetX ?? (challenge.piece === undefined ? undefined : challenge.piece.x - challenge.image.x);
}

/**
 * How far the control may resize before it counts as a different control. Hovering and pressing a
 * slider button changes its own box on most vendors, and that is not a reason to abandon a located gap.
 */
const HANDLE_DRIFT_RATIO = .3;

/**
 * `tolerateHandleHover` keeps the located image and track honest while allowing the control under the
 * pointer to grow; the box it derives from (`challenge`, a bounding box of the control) drifts with it.
 */
function stableChallengeGeometry(previous: SliderChallengeSnapshot, current: SliderChallengeSnapshot, allowHandleMovement = false, tolerateHandleHover = false): boolean {
  if (previous.revision !== current.revision) return false;
  const rects = tolerateHandleHover
    ? [[previous.image, current.image], [previous.track, current.track]] as const
    : [[previous.challenge, current.challenge], [previous.image, current.image], [previous.track, current.track]] as const;
  const stableRects = rects.every(([left, right]) =>
    Math.abs(left.x - right.x) <= .25 && Math.abs(left.y - right.y) <= .25 &&
    Math.abs(left.width - right.width) <= .25 && Math.abs(left.height - right.height) <= .25,
  );
  if (!stableRects) return false;
  const widthTolerance = tolerateHandleHover ? Math.max(.25, previous.handle.width * HANDLE_DRIFT_RATIO) : .25;
  const heightTolerance = tolerateHandleHover ? Math.max(.25, previous.handle.height * HANDLE_DRIFT_RATIO) : .25;
  return Math.abs(previous.handle.y - current.handle.y) <= heightTolerance &&
    Math.abs(previous.handle.width - current.handle.width) <= widthTolerance &&
    Math.abs(previous.handle.height - current.handle.height) <= heightTolerance &&
    (allowHandleMovement || Math.abs(previous.handle.x - current.handle.x) <= .25);
}

/** Tells a replaced challenge from one that merely drifted while the page re-laid out. */
type ChallengeChange = 'challenge-changed' | 'geometry-unstable';
function geometryChangeReason(previous: SliderChallengeSnapshot, current: SliderChallengeSnapshot, allowHandleMovement = false, tolerateHandleHover = false): ChallengeChange | undefined {
  if (stableChallengeGeometry(previous, current, allowHandleMovement, tolerateHandleHover)) return undefined;
  return previous.revision !== current.revision ? 'challenge-changed' : 'geometry-unstable';
}

/**
 * Names which pre-drag condition rejected the run. A single shared label hid a replaced challenge, a
 * hidden tab, background focus loss, and plain user interference behind the same verdict, which left
 * a report with no way to tell them apart afterwards.
 */
function unstableReason(
  value: unknown,
  automatic: boolean,
  challengeChange: (challenge: SliderChallengeSnapshot) => ChallengeChange | undefined,
): ChallengeChange | 'challenge-lost' | 'page-hidden' | 'page-unfocused' | 'user-input' | undefined {
  if (!isDiscovery(value) || value.state !== 'ready') return 'challenge-lost';
  const changed = challengeChange(value.challenge);
  if (changed !== undefined) return changed;
  if (!value.pageVisible) return 'page-hidden';
  if (automatic && !value.pageFocused) return 'page-unfocused';
  if (value.recentUserInput) return 'user-input';
  return undefined;
}

async function activateChallenge(adapter: SliderSolverAdapter, tabId: number, frameId: number, frameOffset: FrameOffset | undefined, discovery: Extract<ContentDiscovery, { state: 'activatable' }>, delay: (durationMs: number) => Promise<void>): Promise<ContentDiscovery> {
  const target = { tabId };
  const x = discovery.activator.rect.x + discovery.activator.rect.width / 2;
  const y = discovery.activator.rect.y + discovery.activator.rect.height / 2;
  let attached = false;
  try {
    await adapter.debugger.attach(target, '1.3');
    attached = true;
    await adapter.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    const point = framePoint({ x, y }, frameOffset);
    await adapter.tabs.sendMessage(tabId, { type: 'captcha:slider-automation-press', x: point.x, y: point.y }, { frameId }).catch(() => undefined);
    try {
      await adapter.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    } finally {
      await adapter.tabs.sendMessage(tabId, { type: 'captcha:slider-automation-disarm' }, { frameId }).catch(() => undefined);
    }
    await adapter.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  } catch {
    return { state: 'unsupported' };
  } finally {
    if (attached) await adapter.debugger.detach(target).catch(() => undefined);
  }
  let latest: ContentDiscovery | undefined;
  for (const wait of [250, 350, 500, 700, 1_000, 1_500]) {
    await delay(wait);
    const current = await adapter.tabs.sendMessage(tabId, { type: 'captcha:slider-discover' }, { frameId }).catch(() => undefined);
    if (!isDiscovery(current)) continue;
    const translated = translateDiscovery(current, frameOffset);
    if (translated.state === 'ready' && !translated.recentUserInput && latest?.state === 'ready' && stableChallengeGeometry(latest.challenge, translated.challenge)) return translated;
    latest = translated;
  }
  return { state: 'not-found' };
}

function outcomeReading(value: unknown): { outcome: 'success' | 'failure' | 'pending' | 'absent' | 'uncertain'; text?: string } {
  if (typeof value !== 'object' || value === null) return { outcome: 'uncertain' };
  const state = (value as { outcome?: unknown }).outcome;
  const text = (value as { text?: unknown }).text;
  return {
    outcome: state === 'success' || state === 'failure' || state === 'pending' || state === 'absent' || state === 'uncertain' ? state : 'uncertain',
    ...(typeof text === 'string' && text.trim() !== '' ? { text: text.slice(0, 400) } : {}),
  };
}

async function sliderActivationProhibited(adapter: SliderSolverAdapter, pageUrl: string, activator: { provider: SliderProvider; explicit?: boolean }): Promise<boolean> {
  try {
    const activation = await adapter.settings.sliderActivationForPage?.(pageUrl);
    if (activation === undefined) return false;
    if (activation.blocked || activation.policy === 'never') return true;
    if (activation.policy === 'all') return false;
    return !(activator.explicit === true || activator.provider !== 'generic');
  } catch { return false; }
}

export async function decodeScreenshot(dataUrl: string): Promise<PixelImage> {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('Canvas is unavailable');
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: pixels.width, height: pixels.height, data: pixels.data };
  } finally {
    bitmap.close();
  }
}

export function createSliderSolver(adapter: SliderSolverAdapter): SliderSolver {
  const delay = adapter.delay ?? ((durationMs: number) => new Promise<void>((resolve) => setTimeout(resolve, durationMs)));
  const random = adapter.random ?? Math.random;
  const target = (tabId: number) => ({ tabId });
  const runGenerations = new Map<number, number>();
  let attemptSequence = 0;

  const diagnosticId = (value: string): string => {
    let hash = 2_166_136_261;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16_777_619);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  };

  return {
    cancel(tabId): void {
      runGenerations.set(tabId, (runGenerations.get(tabId) ?? 0) + 1);
    },
    async solve(tab, trigger, expectedRevision): Promise<SliderRunResult> {
      const runGeneration = (runGenerations.get(tab.id) ?? 0) + 1;
      runGenerations.set(tab.id, runGeneration);
      const cancelled = (): boolean => runGenerations.get(tab.id) !== runGeneration;
      const siteDisabled = async (): Promise<boolean> => trigger === 'automatic' && !await adapter.settings.isSliderEnabled(tab.url);
      const frameId = tab.frameId ?? 0;
      let diagnostic: SliderRunDiagnostic = {
        ...(frameId === 0 ? {} : { frameId }),
        ...(tab.frameUrl === undefined ? {} : { frameSite: tab.frameUrl }),
      };
      const result = (state: SliderResultState, details: Omit<SliderRunResult, 'state' | 'diagnostic'> = {}): SliderRunResult => ({
        state,
        ...details,
        ...(Object.keys(diagnostic).length === 0 ? {} : { diagnostic: { ...diagnostic } }),
      });
      if (trigger === 'automatic' && !await adapter.settings.isSliderEnabled(tab.url)) return result('permission-denied', { reason: 'site-not-enabled' });
      if (cancelled()) return result('permission-denied', { reason: 'run-cancelled' });
      if (!await adapter.permissions.contains({ permissions: ['debugger'] })) return result('permission-denied', { reason: 'debugger-not-granted' });
      if (cancelled()) return result('permission-denied', { reason: 'run-cancelled' });
      diagnostic = { ...diagnostic, attemptId: `slider-${(++attemptSequence).toString(36)}`, phase: 'discovery' };
      let frameOffset: FrameOffset | undefined;
      if (frameId !== 0) {
        const value = await adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-frame-offset', frameUrl: tab.frameUrl }, { frameId: 0 }).catch(() => undefined);
        if (typeof value !== 'object' || value === null) return result('unsupported', { reason: 'frame-offset-unavailable' });
        const candidate = value as Partial<FrameOffset>;
        if (![candidate.x, candidate.y, candidate.viewportWidth, candidate.viewportHeight].every((entry) => typeof entry === 'number' && Number.isFinite(entry))) return result('unsupported', { reason: 'frame-offset-unavailable' });
        frameOffset = candidate as FrameOffset;
      }
      const initialValue = await adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-discover' }, { frameId }).catch(() => undefined);
      const initialDiscovery = isDiscovery(initialValue) ? translateDiscovery(initialValue, frameOffset) : initialValue;
      if (cancelled()) return result('permission-denied', { reason: 'run-cancelled' });
      if (!isDiscovery(initialDiscovery)) return result('failed', { reason: 'content-unavailable' });
      if (expectedRevision !== undefined && sliderDiscoveryKey(initialDiscovery) !== expectedRevision) return result('uncertain', { reason: 'challenge-changed' });
      let discoveryValue: ContentDiscovery = initialDiscovery;
      let discoveredWithoutSlider = false;
      if (discoveryValue.state === 'activatable') {
        diagnostic = { ...diagnostic, provider: discoveryValue.activator.provider, phase: 'activation' };
        if (trigger === 'automatic' && await sliderActivationProhibited(adapter, tab.url, discoveryValue.activator)) {
          return result('policy-blocked', { reason: 'activation-policy' });
        }
        if (!discoveryValue.pageVisible || (trigger === 'automatic' && !discoveryValue.pageFocused)) return result('page-inactive');
        if (discoveryValue.recentUserInput) return result('user-active');
        discoveryValue = await activateChallenge(adapter, tab.id, frameId, frameOffset, discoveryValue, delay);
        if (cancelled()) return result('permission-denied', { reason: 'run-cancelled' });
        if (discoveryValue.state === 'not-found') {
          discoveredWithoutSlider = true;
          try { await adapter.settings.blockSliderActivation?.(hostnameForPage(tab.url)); } catch { /* Remembering the failed activation is best-effort. */ }
        }
      }
      if (discoveryValue.state !== 'ready') {
        if (discoveredWithoutSlider && trigger === 'automatic') return result('not-found', { reason: 'no-slider-after-activation' });
        return result(discoveryValue.state === 'not-found' ? 'not-found' : 'unsupported', { reason: discoveryValue.state });
      }
      if (!discoveryValue.pageVisible) return result('page-inactive');
      if (trigger === 'automatic' && !discoveryValue.pageFocused) return result('page-inactive');
      if (discoveryValue.recentUserInput) return result('user-active');
      const before = discoveryValue.challenge;
      const challengeId = diagnosticId(before.revision);
      // A control that starts at the track's left edge tells where the piece starts; a control parked
      // anywhere else does not, and guessing zero there silently offsets the whole drag.
      const measuredPieceOffsetX = pieceOffsetX(before);
      // A control parked within its own width of the track's left edge starts the run; one parked
      // mid-track does not tell where the piece began. A human-initiated run may use the proximity
      // heuristic, an unattended one may not.
      const handleNearTrackStart = Math.abs((before.handle.x + before.handle.width / 2) - (before.track.x + before.handle.width / 2)) <= Math.max(2, before.handle.width);
      const initialPieceOffsetX = measuredPieceOffsetX
        ?? (trigger === 'manual' || handleNearTrackStart ? Math.max(0, before.handle.x - before.track.x) : undefined);
      const pieceOffsetY = before.pieceMask?.offsetY ?? (before.piece === undefined ? undefined : before.piece.y - before.image.y);
      diagnostic = {
        ...(diagnostic.frameId === undefined ? {} : { frameId: diagnostic.frameId }),
        ...(diagnostic.frameSite === undefined ? {} : { frameSite: diagnostic.frameSite }),
        provider: before.provider,
        attemptId: diagnostic.attemptId,
        challengeId,
        phase: 'localization',
        trackWidth: before.track.width,
        handleWidth: before.handle.width,
        ...(initialPieceOffsetX === undefined ? {} : { pieceOffsetX: initialPieceOffsetX }),
        ...(pieceOffsetY === undefined ? {} : { pieceOffsetY }),
      };
      // Dragging to a guessed starting offset is worse than not dragging.
      if (initialPieceOffsetX === undefined) return result('low-confidence', { reason: 'initial-offset-unknown', challengeRevision: before.revision });
      let confidence: number | undefined;
      let attached = false;
      let pointerPressed = false;
      let lastPointer = { x: 0, y: 0 };
      let releasePointer = async (): Promise<void> => undefined;
      /** Yields to trusted input, naming the checkpoint and the event so a report can tell interference from the extension's own press. */
      const interrupt = async (checkpoint: SliderInterruptCheckpoint): Promise<SliderRunResult | undefined> => {
        const value = await adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-user-active' }, { frameId }).catch(() => undefined);
        const activity = userActivity(value);
        if (activity === undefined) return result('uncertain', { confidence, reason: 'activity-unavailable' });
        if (!activity.active) return undefined;
        diagnostic = {
          ...diagnostic,
          interruptedAt: checkpoint,
          ...(activity.kind === undefined ? {} : { interruptedBy: activity.kind }),
          ...(activity.at === undefined ? {} : { interruptedMsAgo: Math.max(0, Date.now() - activity.at) }),
        };
        return result('uncertain', { confidence, reason: 'user-interrupted' });
      };
      try {
        await adapter.debugger.attach(target(tab.id), '1.3');
        attached = true;
        if (cancelled()) return result('permission-denied', { reason: 'run-cancelled' });
        const screenshotResult = await adapter.debugger.sendCommand(target(tab.id), 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true }).catch(() => undefined);
        const screenshotData = typeof screenshotResult === 'object' && screenshotResult !== null && typeof (screenshotResult as { data?: unknown }).data === 'string'
          ? (screenshotResult as { data: string }).data
          : undefined;
        if (screenshotData === undefined) return result('failed', { reason: 'screenshot-failed' });
        const pixels = await adapter.decodeImage(`data:image/png;base64,${screenshotData}`).catch(() => undefined);
        if (cancelled()) return result('permission-denied', { reason: 'run-cancelled' });
        if (pixels === undefined) return result('failed', { reason: 'screenshot-invalid' });
        const visibleCrop = crop(pixels, before.image, before.viewport);
        if (visibleCrop === undefined) return result('unsupported', { reason: 'image-outside-viewport' });
        const visibleView: SliderImageView = { source: 'viewport', ...visibleCrop };
        const cleanBackground = before.backgroundDataUrl === undefined ? undefined : await adapter.decodeImage(before.backgroundDataUrl).catch(() => undefined);
        const referenceBackground = before.referenceBackgroundDataUrl === undefined ? undefined : await adapter.decodeImage(before.referenceBackgroundDataUrl).catch(() => undefined);
        const cleanView = cleanBackground === undefined ? undefined : {
          source: referenceBackground === undefined ? 'background' as const : 'paired-background' as const,
          image: cleanBackground,
          ...(referenceBackground === undefined ? {} : { referenceImage: referenceBackground }),
          scaleX: cleanBackground.width / before.image.width,
          scaleY: cleanBackground.height / before.image.height,
        };
        const attempts = (cleanView === undefined ? [visibleView] : [cleanView, visibleView]).map((view) => locateInView(before, view));
        const rankedAttempts = [...attempts].sort((left, right) => (right.location?.confidence ?? 0) - (left.location?.confidence ?? 0));
        const acceptedAttempts = attempts
          .filter((attempt) => attempt.location !== undefined && attempt.location.confidence >= confidenceThreshold(attempt.location.method))
          .sort((left, right) => imageSourcePriority(right.view.source) - imageSourcePriority(left.view.source) || (right.location?.confidence ?? 0) - (left.location?.confidence ?? 0));
        const selected = acceptedAttempts[0] ?? rankedAttempts[0]!;
        const alternative = rankedAttempts.find((attempt) => attempt !== selected);
        const selectedThreshold = selected.location === undefined ? DEFAULT_MASKED_CONFIDENCE : confidenceThreshold(selected.location.method);
        const accepted = acceptedAttempts.length === 0 ? undefined : selected;
        const { view: cropped, location } = selected;
        diagnostic = {
          ...diagnostic,
          imageWidth: cropped.image.width,
          imageHeight: cropped.image.height,
          scaleX: cropped.scaleX,
          scaleY: cropped.scaleY,
          imageSource: cropped.source,
          confidenceThreshold: selectedThreshold,
          ...(alternative === undefined ? {} : {
            alternativeImageSource: alternative.view.source,
            alternativeConfidence: alternative.location?.confidence ?? 0,
          }),
        };
        if (location !== undefined) diagnostic = {
          ...diagnostic,
          gapX: location.x,
          gapY: location.y,
          localizationMethod: location.method,
          localizationScore: location.score,
        };
        if (accepted === undefined || location === undefined) return result('low-confidence', { confidence: location?.confidence ?? 0, challengeRevision: before.revision });
        confidence = location.confidence;
        const verifyRaw = await adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-discover' }, { frameId }).catch(() => undefined);
        const verifyValue = isDiscovery(verifyRaw) ? translateDiscovery(verifyRaw, frameOffset) : verifyRaw;
        if (cancelled()) return result('permission-denied', { reason: 'run-cancelled' });
        const unstable = unstableReason(verifyValue, trigger === 'automatic', (challenge) => challenge.revision === before.revision ? undefined : 'challenge-changed');
        if (unstable !== undefined) return result('uncertain', { confidence, reason: unstable });
        let start = { x: before.handle.x + before.handle.width / 2, y: before.handle.y + before.handle.height / 2 };
        const desiredPieceOffsetX = location.x / cropped.scaleX;
        diagnostic = { ...diagnostic, phase: 'execution', desiredPieceOffsetX, startX: start.x };
        lastPointer = start;
        releasePointer = async () => {
          if (!attached || !pointerPressed) return;
          await adapter.debugger.sendCommand(target(tab.id), 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: lastPointer.x, y: lastPointer.y, button: 'left', buttons: 0, clickCount: 1 }).catch(() => undefined);
          pointerPressed = false;
        };
        const armAutomationPress = async (point: { x: number; y: number }): Promise<unknown> =>
          adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-automation-press', x: point.x, y: point.y }, { frameId }).catch(() => undefined);
        const pointerInterrupt = await interrupt('before-pointer');
        if (pointerInterrupt !== undefined) return pointerInterrupt;
        // The frame reports where the announced move landed: a frame offset that drifted would otherwise
        // send the whole drag to a point the widget never sees.
        const intendedPoint = framePoint(start, frameOffset);
        await armAutomationPress(intendedPoint);
        await adapter.debugger.sendCommand(target(tab.id), 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: start.x, y: start.y });
        await delay(45 + Math.round(random() * 45));
        const delivered = deliveredInput(await adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-input-record' }, { frameId }).catch(() => undefined));
        let pressShift = { x: 0, y: 0 };
        if (delivered !== undefined) {
          const shift = { x: intendedPoint.x - delivered.x, y: intendedPoint.y - delivered.y };
          diagnostic = { ...diagnostic, pressDeltaX: shift.x, pressDeltaY: shift.y, ...(delivered.target === undefined ? {} : { pressTargetEvent: delivered.target }) };
          if (Math.abs(shift.x) > 2 || Math.abs(shift.y) > 2) {
            pressShift = shift;
            start.x += shift.x;
            start.y += shift.y;
            lastPointer = start;
            await armAutomationPress(framePoint(start, frameOffset));
            await adapter.debugger.sendCommand(target(tab.id), 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: start.x, y: start.y });
            await delay(45 + Math.round(random() * 45));
          }
        }
        if (await siteDisabled()) return result('permission-denied', { confidence, reason: 'site-not-enabled' });
        const beforePressRaw = await adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-discover' }, { frameId }).catch(() => undefined);
        const beforePress = isDiscovery(beforePressRaw) ? translateDiscovery(beforePressRaw, frameOffset) : beforePressRaw;
        const unstableBeforePress = unstableReason(beforePress, trigger === 'automatic', (challenge) => geometryChangeReason(before, challenge, true, true));
        if (unstableBeforePress !== undefined) return result('uncertain', { confidence, reason: unstableBeforePress });
        // The pointer is now resting on the control, so it reports its hovered box: press where it is,
        // not where it was before the hover changed it.
        if (isDiscovery(beforePress) && beforePress.state === 'ready') {
          const hovered = beforePress.challenge.handle;
          const center = { x: hovered.x + hovered.width / 2 + pressShift.x, y: hovered.y + hovered.height / 2 + pressShift.y };
          if (Math.abs(center.x - start.x) > .25 || Math.abs(center.y - start.y) > .25) {
            start = center;
            lastPointer = start;
            await adapter.debugger.sendCommand(target(tab.id), 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: start.x, y: start.y });
            await delay(45 + Math.round(random() * 45));
          }
        }
        const pressInterrupt = await interrupt('before-press');
        if (pressInterrupt !== undefined) return pressInterrupt;
        const pressLabel = pressedTarget(await armAutomationPress(framePoint(start, frameOffset)));
        if (pressLabel !== undefined) diagnostic = { ...diagnostic, pressedTarget: pressLabel };
        if (cancelled()) {
          await adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-automation-disarm' }, { frameId }).catch(() => undefined);
          return result('permission-denied', { reason: 'run-cancelled' });
        }
        try {
          await adapter.debugger.sendCommand(target(tab.id), 'Input.dispatchMouseEvent', { type: 'mousePressed', x: start.x, y: start.y, button: 'left', buttons: 1, clickCount: 1 });
        } finally {
          await adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-automation-disarm' }, { frameId }).catch(() => undefined);
        }
        pointerPressed = true;
        await delay(70 + Math.round(random() * 70));
        const dragPlan = planSliderDrag({
          startX: start.x,
          desiredPieceOffsetX,
          initialPieceOffsetX,
          trackX: before.track.x,
          trackWidth: before.track.width,
          handleWidth: before.handle.width,
        });
        const { endX } = dragPlan;
        diagnostic = { ...diagnostic, startX: start.x, ...dragPlan };
        const points = dragPoints(start, endX, random);
        for (const [index, point] of points.entries()) {
          if (index % 4 === 0) {
            if (cancelled()) {
              await releasePointer();
              return result('permission-denied', { confidence, reason: 'run-cancelled' });
            }
            if (index % 8 === 0 && await siteDisabled()) {
              await releasePointer();
              return result('permission-denied', { confidence, reason: 'site-not-enabled' });
            }
            const dragInterrupt = await interrupt('during-drag');
            if (dragInterrupt !== undefined) {
              await releasePointer();
              return dragInterrupt;
            }
          }
          lastPointer = point;
          await adapter.debugger.sendCommand(target(tab.id), 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'left', buttons: 1 });
          await delay(16 + Math.round(random() * 16));
          if (index === Math.floor(points.length * .72)) await delay(35 + Math.round(random() * 45));
          if (index === Math.floor(points.length / 2)) {
            const midRaw = await adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-discover' }, { frameId }).catch(() => undefined);
            const midValue = isDiscovery(midRaw) ? translateDiscovery(midRaw, frameOffset) : midRaw;
            if (isDiscovery(midValue) && midValue.state === 'ready') {
              const midPieceOffsetX = pieceOffsetX(midValue.challenge);
              diagnostic = { ...diagnostic, midHandleX: midValue.challenge.handle.x, ...(midPieceOffsetX === undefined ? {} : { midPieceOffsetX }) };
            }
          }
        }
        let end = points.at(-1) ?? { x: endX, y: start.y };
        for (let measurement = 0; measurement < 2; measurement += 1) {
          await delay(45);
          const feedbackRaw = await adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-discover' }, { frameId }).catch(() => undefined);
          const feedbackValue = isDiscovery(feedbackRaw) ? translateDiscovery(feedbackRaw, frameOffset) : feedbackRaw;
          if (!isDiscovery(feedbackValue) || feedbackValue.state !== 'ready') {
            await releasePointer();
            return result('uncertain', { confidence, reason: 'challenge-lost' });
          }
          const feedbackChange = geometryChangeReason(before, feedbackValue.challenge, true, true);
          if (feedbackChange !== undefined) {
            await releasePointer();
            return result('uncertain', { confidence, reason: feedbackChange });
          }
          const actualPieceOffsetX = pieceOffsetX(feedbackValue.challenge);
          const actualHandleX = feedbackValue.challenge.handle.x;
          diagnostic = { ...diagnostic, actualHandleX, handleMovedX: actualHandleX - before.handle.x, ...(actualPieceOffsetX === undefined ? {} : { actualPieceOffsetX }) };
          if (actualPieceOffsetX === undefined) break;
          const pieceErrorX = desiredPieceOffsetX - actualPieceOffsetX;
          diagnostic = { ...diagnostic, pieceErrorX, correctionX: end.x - endX };
          if (Math.abs(pieceErrorX) < .5 || measurement === 1) break;
          // Nothing moved while the pointer travelled: the widget ignored the drag, so a longer second drag is guesswork.
          if (Math.abs(actualPieceOffsetX - initialPieceOffsetX) < 2) return result('uncertain', { confidence, reason: 'piece-unmoved' });
          const correctedX = planSliderDrag({
            startX: end.x,
            desiredPieceOffsetX,
            initialPieceOffsetX: actualPieceOffsetX,
            trackX: before.track.x,
            trackWidth: before.track.width,
            handleWidth: before.handle.width,
          }).endX;
          if (Math.abs(correctedX - end.x) < .05) break;
          end = { x: correctedX, y: end.y };
          diagnostic = { ...diagnostic, correctionX: end.x - endX };
          await adapter.debugger.sendCommand(target(tab.id), 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: end.x, y: end.y, button: 'left', buttons: 1 });
          lastPointer = end;
        }
        const releaseInterrupt = await interrupt('before-release');
        if (releaseInterrupt !== undefined) {
          await releasePointer();
          return releaseInterrupt;
        }
        if (cancelled()) {
          await releasePointer();
          return result('permission-denied', { confidence, reason: 'run-cancelled' });
        }
        await delay(55 + Math.round(random() * 45));
        await adapter.debugger.sendCommand(target(tab.id), 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: end.x, y: end.y, button: 'left', buttons: 0, clickCount: 1 });
        pointerPressed = false;
        diagnostic = { ...diagnostic, releaseX: end.x, finalDragX: end.x - start.x };
      } catch {
        await releasePointer();
        return result('failed', { confidence, reason: attached ? 'input-failed' : 'debugger-unavailable' });
      } finally {
        await releasePointer();
        if (attached) await adapter.debugger.detach(target(tab.id)).catch(() => undefined);
      }
      const outcomeObservations: string[] = [];
      diagnostic = { ...diagnostic, phase: 'outcome' };
      for (const wait of [250, 500, 750, 1_000]) {
        await delay(wait);
        if (cancelled()) return result('permission-denied', { confidence, reason: 'run-cancelled' });
        if (await siteDisabled()) return result('permission-denied', { confidence, reason: 'site-not-enabled' });
        const reading = outcomeReading(await adapter.tabs.sendMessage(tab.id, { type: 'captcha:slider-outcome', revision: before.revision }, { frameId }).catch(() => undefined));
        outcomeObservations.push(reading.outcome);
        diagnostic = { ...diagnostic, outcomeSequence: outcomeObservations.join('>'), ...(reading.text === undefined ? {} : { outcomeText: reading.text }) };
        if (reading.outcome === 'success') return result('success', { confidence, challengeRevision: before.revision });
        if (reading.outcome === 'failure') return result('failed', { confidence, reason: 'challenge-rejected', challengeRevision: before.revision });
        if (reading.outcome === 'absent') return result('uncertain', { confidence, reason: 'challenge-disappeared', challengeRevision: before.revision });
      }
      return result('uncertain', { confidence, reason: 'outcome-timeout' });
    },
  };
}
