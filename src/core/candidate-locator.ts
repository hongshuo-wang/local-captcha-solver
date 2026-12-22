/**
 * Page-level CAPTCHA location.
 *
 * A single additive score cannot answer the question the page actually asks: *which* image is the
 * CAPTCHA. Summing evidence lets a logo with captcha-like dimensions outscore a real CAPTCHA that
 * sits in a plain `<div>`, and it makes every caller re-decide with its own threshold.
 *
 * This module answers in two steps instead. Each image is classified into an evidence *tier* — a
 * kind of proof, not a number — and the page yields at most one automatic candidate: the only image
 * that reaches the strongest tier present. Two images at the same tier is an ambiguous page, and an
 * ambiguous page fills nothing.
 *
 * Geometry is never a tier. Size and aspect ratio narrow a search; they never justify a fill, because
 * banners, icons, and QR codes are all captcha-shaped.
 */
import { hasCaptchaWording, hasDisqualifyingDimensions, hasNegativeSignal, type CandidateSnapshot } from './candidate-scorer';

/** Strongest first. `bound` is the user's own choice and outranks every automatic signal. */
export const LOCATOR_TIERS = ['bound', 'semantic-structural', 'semantic', 'structural'] as const;
export type LocatorTier = typeof LOCATOR_TIERS[number] | 'none';

export interface LocatorInput {
  /** The user bound this image to a field for this page. */
  readonly bound: boolean;
  readonly candidate: CandidateSnapshot;
}

export interface LocatorVerdict {
  readonly tier: LocatorTier;
  /** Whether this image alone may trigger an automatic read. */
  readonly eligible: boolean;
  readonly reasons: readonly string[];
}

export interface PageLocation<T> {
  /** The one image an automatic read may run on, or null when nothing qualifies. */
  readonly winner: T | null;
  readonly tier: LocatorTier;
  /** Every image that reached the winning tier, strongest first, so a diagnostic can show the order. */
  readonly tied: readonly T[];
  readonly reasons: readonly string[];
}

export function evaluateLocation(input: LocatorInput): LocatorVerdict {
  const { bound, candidate } = input;
  const attrWording = hasCaptchaWording(candidate.attrText);
  const nearbyWording = hasCaptchaWording(candidate.nearbyText);
  const negative = hasNegativeSignal(`${candidate.attrText} ${candidate.nearbyText}`);

  if (bound) return { tier: 'bound', eligible: true, reasons: ['bound by the user'] };

  if (negative) {
    // A word like "logo" is direct evidence against, so it outranks every weaker positive signal.
    return { tier: 'none', eligible: false, reasons: ['logo, avatar, or icon signal'] };
  }

  if (hasDisqualifyingDimensions(candidate)) {
    return { tier: 'none', eligible: false, reasons: ['non-captcha image dimensions'] };
  }

  const semantic = attrWording || nearbyWording;
  const structural = candidate.inForm || candidate.nearShortInput;

  if (semantic && structural) {
    return {
      tier: 'semantic-structural',
      eligible: true,
      reasons: [
        attrWording ? 'captcha wording on the image' : 'captcha wording beside the image',
        candidate.inForm ? 'inside a form' : 'next to a short input',
      ],
    };
  }
  if (semantic) {
    return {
      tier: 'semantic',
      eligible: true,
      reasons: [attrWording ? 'captcha wording on the image' : 'captcha wording beside the image'],
    };
  }
  if (candidate.inForm && candidate.nearShortInput) {
    return {
      tier: 'structural',
      eligible: false,
      reasons: ['inside a form next to a short input without captcha wording'],
    };
  }
  return {
    tier: 'none',
    eligible: false,
    reasons: [
      structural ? 'only one structural signal' : 'no captcha wording and no structural signal',
      'size alone never selects an image',
    ],
  };
}

function tierRank(tier: LocatorTier): number {
  const index = LOCATOR_TIERS.indexOf(tier as (typeof LOCATOR_TIERS)[number]);
  return index < 0 ? LOCATOR_TIERS.length : index;
}

/**
 * How many distinct signals an eligible candidate carries. The tier decides whether an image may be
 * filled at all; this only orders images that already cleared the same bar, so a page with a captcha
 * and a captcha-shaped neighbour still has one answer instead of a coin flip.
 */
function specificity(candidate: CandidateSnapshot): number {
  return (hasCaptchaWording(candidate.attrText) ? 2 : 0)
    + (hasCaptchaWording(candidate.nearbyText) ? 1 : 0)
    + (candidate.inForm ? 1 : 0)
    + (candidate.nearShortInput ? 1 : 0);
}

/**
 * Pick the page's single automatic candidate. `entries` must carry the element the caller will act
 * on; this function only decides, so it stays free of the DOM.
 */
export function locatePage<T>(
  entries: readonly { readonly item: T; readonly input: LocatorInput }[],
): PageLocation<T> {
  const evaluated = entries.map((entry, order) => ({
    ...entry,
    order,
    verdict: evaluateLocation(entry.input),
    weight: specificity(entry.input.candidate),
  }));
  const eligible = evaluated.filter((entry) => entry.verdict.eligible);
  if (eligible.length === 0) {
    return { winner: null, tier: 'none', tied: [], reasons: ['no image carries captcha evidence'] };
  }
  const best = eligible.reduce(
    (current, entry) => (tierRank(entry.verdict.tier) < tierRank(current) ? entry.verdict.tier : current),
    eligible[0]!.verdict.tier,
  );
  const tied = eligible
    .filter((entry) => entry.verdict.tier === best)
    .sort((left, right) => right.weight - left.weight || left.order - right.order);
  const winner = tied[0]!;
  return {
    winner: winner.item,
    tier: best,
    tied: tied.map((entry) => entry.item),
    reasons: winner.verdict.reasons,
  };
}
