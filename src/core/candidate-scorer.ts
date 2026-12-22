import type { CaptchaCandidateScorer, ScoreResult } from './types';

export const AUTOMATIC_CANDIDATE_THRESHOLD = 70;

export interface CandidateSnapshot {
  attrText: string;
  nearbyText: string;
  width: number;
  height: number;
  inForm: boolean;
  nearShortInput: boolean;
}

const CAPTCHA_TERMS = /(?:\b(?:captcha|verification|verify|security\s*code|challenge)\b|验证码|校验码|图形码)/i;
const CODE_IMAGE_ATTRIBUTE = /(?:^|[\s_-])code[\s_-]*(?:img|image)(?:$|[\s_-])/i;
const LEGACY_CAPTCHA_ATTRIBUTE = /(?:^|[\s_-])(?:(?:verify|verification|validate|validation|vaildata|check|auth|security|rand)[\s_-]*code|yzm)(?=$|[\s_-]|img|image)/i;
const NEGATIVE_TERMS = /(?:\b(?:logo|avatar|icon|profile|banner|hero|qrcode|qr[-_]?code|badge|screenshot|snippet|diagram|emoji)\b|二维码|头像|图标|徽章|截图|代码块)/i;

/**
 * Whether known image dimensions rule out a single-line static text CAPTCHA (icons, square avatars/QR codes,
 * or large content screenshots). Unknown dimensions (`0`) are not disqualified here.
 */
export function hasDisqualifyingDimensions(candidate: Pick<CandidateSnapshot, 'width' | 'height'>): boolean {
  if (candidate.width <= 0 || candidate.height <= 0) return false;
  const aspectRatio = candidate.width / candidate.height;
  return candidate.width < 40 || candidate.height < 16 ||
    candidate.width > 420 || candidate.height > 180 ||
    candidate.width * candidate.height > 60_000 ||
    aspectRatio < 1.15 || aspectRatio > 10;
}

/**
 * Whether the text names a CAPTCHA. The image locator and the diagnostic score both read the same
 * patterns, so a wording change cannot make one of them disagree with the other.
 */
export function hasCaptchaWording(text: string): boolean {
  return captchaKeyword(text) !== undefined;
}

export function captchaKeyword(text: string): string | undefined {
  return firstMatch(text, [CAPTCHA_TERMS, CODE_IMAGE_ATTRIBUTE, LEGACY_CAPTCHA_ATTRIBUTE])?.trim();
}

/** Whether the text names something that is explicitly not a CAPTCHA. */
export function hasNegativeSignal(text: string): boolean {
  return NEGATIVE_TERMS.test(text);
}

export function scoreCaptchaCandidate(candidate: CandidateSnapshot): ScoreResult {
  const reasons: string[] = [];
  let score = 0;
  let attrMatch: string | undefined;
  let nearbyMatch: string | undefined;

  attrMatch = captchaKeyword(candidate.attrText);
  if (attrMatch !== undefined) {
    score += 35;
    reasons.push('captcha or verification attribute');
  }
  nearbyMatch = firstMatch(candidate.nearbyText, [CAPTCHA_TERMS]);
  if (nearbyMatch !== undefined) {
    score += 20;
    reasons.push('captcha or verification nearby text');
  }

  const aspectRatio = candidate.height > 0 ? candidate.width / candidate.height : Number.POSITIVE_INFINITY;
  if (candidate.width >= 50 && candidate.width <= 360 && candidate.height >= 20 && candidate.height <= 140 && aspectRatio >= 1.2 && aspectRatio <= 8) {
    score += 20;
    reasons.push('compact captcha-like dimensions');
  }
  if (candidate.inForm) {
    score += 10;
    reasons.push('inside form');
  }
  if (candidate.nearShortInput) {
    score += 10;
    reasons.push('near short input');
  }

  if (NEGATIVE_TERMS.test(`${candidate.attrText} ${candidate.nearbyText}`)) {
    score -= 45;
    reasons.push('logo, avatar, or icon signal');
  }
  if (candidate.width > 600 || candidate.height > 300 || candidate.width * candidate.height > 150_000) {
    score -= 40;
    reasons.push('large content-image dimensions');
  }

  return { score: Math.max(0, Math.min(100, score)), reasons, ...(attrMatch === undefined ? {} : { attrMatch }), ...(nearbyMatch === undefined ? {} : { nearbyMatch }) };
}

function firstMatch(text: string, patterns: readonly RegExp[]): string | undefined {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match !== null) return match[0];
  }
  return undefined;
}

export const captchaCandidateScorer: CaptchaCandidateScorer<CandidateSnapshot> = {
  score: scoreCaptchaCandidate,
};
