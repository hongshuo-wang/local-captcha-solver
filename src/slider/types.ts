export const SLIDER_RESULT_STATES = [
  'success',
  'not-found',
  'unsupported',
  'low-confidence',
  'permission-denied',
  'policy-blocked',
  'page-inactive',
  'user-active',
  'failed',
  'uncertain',
] as const;

export type SliderResultState = typeof SLIDER_RESULT_STATES[number];

/** Trusted input the automation yields to, and the checkpoints where it yields. */
export const SLIDER_INPUT_KINDS = ['pointerdown', 'keydown', 'wheel'] as const;
export type SliderInputKind = typeof SLIDER_INPUT_KINDS[number];
export function isSliderInputKind(value: unknown): value is SliderInputKind { return SLIDER_INPUT_KINDS.some((kind) => kind === value); }

export const SLIDER_INTERRUPT_CHECKPOINTS = ['before-pointer', 'before-press', 'during-drag', 'before-release'] as const;
export type SliderInterruptCheckpoint = typeof SLIDER_INTERRUPT_CHECKPOINTS[number];
export function isSliderInterruptCheckpoint(value: unknown): value is SliderInterruptCheckpoint { return SLIDER_INTERRUPT_CHECKPOINTS.some((checkpoint) => checkpoint === value); }

export type SliderProvider = 'aliyun' | 'bytedance' | 'geetest' | 'geetest-v4' | 'yidun' | 'generic';

export type SliderImageSource = 'paired-background' | 'background' | 'viewport';
export type SliderLocalizationMethod = 'reference-difference' | 'texture' | 'shape' | 'geometry' | 'edge-perimeter';
export type SliderDiagnosticPhase = 'discovery' | 'activation' | 'localization' | 'execution' | 'outcome';

export interface SliderRunDiagnostic {
  readonly provider?: SliderProvider;
  readonly frameSite?: string;
  readonly frameId?: number;
  readonly attemptId?: string;
  readonly challengeId?: string;
  readonly phase?: SliderDiagnosticPhase;
  readonly interruptedAt?: SliderInterruptCheckpoint;
  readonly interruptedBy?: SliderInputKind;
  readonly interruptedMsAgo?: number;
  readonly imageSource?: SliderImageSource;
  readonly localizationMethod?: SliderLocalizationMethod;
  readonly localizationScore?: number;
  readonly confidenceThreshold?: number;
  readonly alternativeImageSource?: SliderImageSource;
  readonly alternativeConfidence?: number;
  readonly gapX?: number;
  readonly gapY?: number;
  /** What the announced press actually landed on, so an overlay above the handle is visible in the record. */
  readonly pressedTarget?: string;
  readonly pressTargetEvent?: string;
  readonly pressDeltaX?: number;
  readonly pressDeltaY?: number;
  readonly midPieceOffsetX?: number;
  readonly midHandleX?: number;
  readonly actualHandleX?: number;
  readonly handleMovedX?: number;
  readonly pieceOffsetX?: number;
  readonly pieceOffsetY?: number;
  readonly desiredPieceOffsetX?: number;
  readonly actualPieceOffsetX?: number;
  readonly pieceErrorX?: number;
  readonly correctionX?: number;
  readonly imageWidth?: number;
  readonly imageHeight?: number;
  readonly trackWidth?: number;
  readonly handleWidth?: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly startX?: number;
  readonly requestedEndX?: number;
  readonly endX?: number;
  readonly releaseX?: number;
  readonly plannedDragX?: number;
  readonly finalDragX?: number;
  readonly outcomeSequence?: string;
  /** The challenge's own wording when the verdict was read, so a missing verdict can be diagnosed later. */
  readonly outcomeText?: string;
}

export interface SliderRunResult {
  state: SliderResultState;
  confidence?: number;
  reason?: string;
  challengeRevision?: string;
  diagnostic?: SliderRunDiagnostic;
}

export interface SliderActivity {
  state: 'running' | SliderResultState;
  trigger: 'manual' | 'automatic';
  at: number;
  confidence?: number;
  reason?: string;
}

export interface SliderSiteState {
  supported: boolean;
  enabled: boolean;
  debuggerGranted: boolean;
  hostname?: string;
  activity?: SliderActivity;
}

export interface SliderSolver {
  solve(tab: { id: number; url: string; windowId?: number; frameId?: number; frameUrl?: string }, trigger: 'manual' | 'automatic', expectedRevision?: string): Promise<SliderRunResult>;
  cancel?(tabId: number): void;
}
