export interface PixelImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface GapLocatorInput {
  image: PixelImage;
  referenceImage?: PixelImage;
  expectedSize: number;
  expectedY?: number;
  minimumX?: number;
  pieceMask?: {
    offsetY: number;
    width: number;
    height: number;
    alpha: readonly number[];
    luminance?: readonly number[];
  };
}

export interface GapLocation {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
  score: number;
  method: 'reference-difference' | 'texture' | 'shape' | 'geometry' | 'edge-perimeter';
}

const MINIMUM_TEXTURE_CORRELATION = .52;
const MINIMUM_GEOMETRY_EVIDENCE = .42;
const MINIMUM_GEOMETRY_SEPARATION = .18;
const GEOMETRY_CONFIDENCE_CAP = .72;
const MINIMUM_SHAPE_COMPLEXITY = .035;
const MINIMUM_SHAPE_EDGE_EVIDENCE = .58;
const MINIMUM_SHAPE_EDGE_SEPARATION = .25;
const SHAPE_CONFIDENCE_CAP = .72;
const MINIMUM_REFERENCE_DIFFERENCE = 18;
const MINIMUM_REFERENCE_COVERAGE = .35;
const MINIMUM_REFERENCE_SEPARATION = .3;

function luminance(image: PixelImage): Float32Array {
  const output = new Float32Array(image.width * image.height);
  for (let index = 0, pixel = 0; index < image.data.length; index += 4, pixel += 1) {
    output[pixel] = image.data[index]! * .2126 + image.data[index + 1]! * .7152 + image.data[index + 2]! * .0722;
  }
  return output;
}

function gradientMap(gray: Float32Array, width: number, height: number): Float32Array {
  const gradient = new Float32Array(gray.length);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      const dx = gray[index + 1]! - gray[index - 1]!;
      const dy = gray[index + width]! - gray[index - width]!;
      gradient[index] = Math.min(255, Math.abs(dx) + Math.abs(dy));
    }
  }
  return gradient;
}

function integral(values: Float32Array, width: number, height: number): Float64Array {
  const stride = width + 1;
  const output = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let x = 0; x < width; x += 1) {
      row += values[y * width + x]!;
      output[(y + 1) * stride + x + 1] = output[y * stride + x + 1]! + row;
    }
  }
  return output;
}

function areaSum(map: Float64Array, width: number, x: number, y: number, w: number, h: number): number {
  const stride = width + 1;
  const right = x + w;
  const bottom = y + h;
  return map[bottom * stride + right]! - map[y * stride + right]! - map[bottom * stride + x]! + map[y * stride + x]!;
}

function perimeterScore(map: Float64Array, width: number, x: number, y: number, size: number): number {
  const band = Math.max(2, Math.round(size * .09));
  const outer = areaSum(map, width, x, y, size, size);
  const innerSize = size - band * 2;
  if (innerSize <= 0) return 0;
  const inner = areaSum(map, width, x + band, y + band, innerSize, innerSize);
  const perimeterArea = size * size - innerSize * innerSize;
  return (outer - inner) / perimeterArea - (inner / (innerSize * innerSize)) * .2;
}

function maskEdges(mask: NonNullable<GapLocatorInput['pieceMask']>): Array<{ x: number; y: number }> {
  const threshold = mask.alpha.some((value) => value > 128) ? 128 : 20;
  const opaque = (x: number, y: number) => mask.alpha[y * mask.width + x]! > threshold;
  const edges: Array<{ x: number; y: number }> = [];
  for (let y = 1; y < mask.height - 1; y += 1) for (let x = 1; x < mask.width - 1; x += 1) {
    if (opaque(x, y) && (!opaque(x - 1, y) || !opaque(x + 1, y) || !opaque(x, y - 1) || !opaque(x, y + 1))) edges.push({ x, y });
  }
  return edges;
}

function maskShapeComplexity(mask: NonNullable<GapLocatorInput['pieceMask']>): number {
  const threshold = mask.alpha.some((value) => value > 128) ? 128 : 20;
  let minimumX = mask.width;
  let minimumY = mask.height;
  let maximumX = -1;
  let maximumY = -1;
  for (let y = 0; y < mask.height; y += 1) for (let x = 0; x < mask.width; x += 1) {
    if (mask.alpha[y * mask.width + x]! <= threshold) continue;
    minimumX = Math.min(minimumX, x);
    minimumY = Math.min(minimumY, y);
    maximumX = Math.max(maximumX, x);
    maximumY = Math.max(maximumY, y);
  }
  if (maximumX < minimumX || maximumY < minimumY) return 0;
  let transparent = 0;
  const area = (maximumX - minimumX + 1) * (maximumY - minimumY + 1);
  for (let y = minimumY; y <= maximumY; y += 1) for (let x = minimumX; x <= maximumX; x += 1) {
    if (mask.alpha[y * mask.width + x]! <= threshold) transparent += 1;
  }
  return transparent / area;
}

function shapeEdgeScore(gradient: Float32Array, imageWidth: number, x: number, y: number, edges: readonly { x: number; y: number }[]): number {
  let sum = 0;
  let covered = 0;
  let strong = 0;
  for (const edge of edges) {
    let nearbyMaximum = 0;
    for (let offsetY = -2; offsetY <= 2; offsetY += 1) for (let offsetX = -2; offsetX <= 2; offsetX += 1) {
      const distance = Math.abs(offsetX) + Math.abs(offsetY);
      const decay = distance === 0 ? 1 : distance === 1 ? .94 : distance === 2 ? .86 : .76;
      nearbyMaximum = Math.max(nearbyMaximum, gradient[(y + edge.y + offsetY) * imageWidth + x + edge.x + offsetX]! * decay);
    }
    sum += Math.min(nearbyMaximum, 140);
    if (nearbyMaximum >= 26) covered += 1;
    if (nearbyMaximum >= 52) strong += 1;
  }
  return sum / edges.length * .45 + covered / edges.length * 45 + strong / edges.length * 20;
}

function maskRegions(mask: NonNullable<GapLocatorInput['pieceMask']>): { inside: Array<{ x: number; y: number }>; ring: Array<{ x: number; y: number }> } | undefined {
  const opaque = (x: number, y: number) => mask.alpha[y * mask.width + x]! > 220;
  const inside: Array<{ x: number; y: number }> = [];
  const ring: Array<{ x: number; y: number }> = [];
  for (let y = 1; y < mask.height - 1; y += 1) for (let x = 1; x < mask.width - 1; x += 1) {
    if (opaque(x, y)) {
      if (x % 2 === 0 && y % 2 === 0 && opaque(x - 1, y) && opaque(x + 1, y) && opaque(x, y - 1) && opaque(x, y + 1)) inside.push({ x, y });
      continue;
    }
    let nearPiece = false;
    for (let offsetY = -3; offsetY <= 3 && !nearPiece; offsetY += 1) for (let offsetX = -3; offsetX <= 3; offsetX += 1) {
      const sampleX = x + offsetX;
      const sampleY = y + offsetY;
      if (sampleX >= 0 && sampleY >= 0 && sampleX < mask.width && sampleY < mask.height && opaque(sampleX, sampleY)) nearPiece = true;
    }
    if (nearPiece) ring.push({ x, y });
  }
  return inside.length >= 24 && ring.length >= 16 ? { inside, ring } : undefined;
}

function regionContrast(luminanceMap: Float32Array, imageWidth: number, x: number, y: number, regions: NonNullable<ReturnType<typeof maskRegions>>): number {
  let insideSum = 0;
  let ringSum = 0;
  for (const sample of regions.inside) insideSum += luminanceMap[(y + sample.y) * imageWidth + x + sample.x]!;
  for (const sample of regions.ring) ringSum += luminanceMap[(y + sample.y) * imageWidth + x + sample.x]!;
  return Math.abs(insideSum / regions.inside.length - ringSum / regions.ring.length);
}

function textureCorrelation(backgroundLuminance: Float32Array, imageWidth: number, x: number, y: number, mask: NonNullable<GapLocatorInput['pieceMask']>): { tone: number; detail?: number } | undefined {
  if (mask.luminance?.length !== mask.alpha.length) return undefined;
  let pieceSum = 0;
  let backgroundSum = 0;
  let count = 0;
  const margin = Math.max(3, Math.round(Math.min(mask.width, mask.height) * .1));
  for (let sampleY = margin; sampleY < mask.height - margin; sampleY += 2) for (let sampleX = margin; sampleX < mask.width - margin; sampleX += 2) {
    const index = sampleY * mask.width + sampleX;
    if (mask.alpha[index]! < 220 || mask.alpha[index - 1]! < 220 || mask.alpha[index + 1]! < 220 || mask.alpha[index - mask.width]! < 220 || mask.alpha[index + mask.width]! < 220) continue;
    pieceSum += mask.luminance[index]!;
    backgroundSum += backgroundLuminance[(y + sampleY) * imageWidth + x + sampleX]!;
    count += 1;
  }
  if (count < 24) return undefined;
  const pieceMean = pieceSum / count;
  const backgroundMean = backgroundSum / count;
  let covariance = 0;
  let pieceVariance = 0;
  let backgroundVariance = 0;
  let detailProduct = 0;
  let pieceDetailEnergy = 0;
  let backgroundDetailEnergy = 0;
  for (let sampleY = margin; sampleY < mask.height - margin; sampleY += 2) for (let sampleX = margin; sampleX < mask.width - margin; sampleX += 2) {
    const index = sampleY * mask.width + sampleX;
    if (mask.alpha[index]! < 220 || mask.alpha[index - 1]! < 220 || mask.alpha[index + 1]! < 220 || mask.alpha[index - mask.width]! < 220 || mask.alpha[index + mask.width]! < 220) continue;
    const pieceDelta = mask.luminance[index]! - pieceMean;
    const backgroundDelta = backgroundLuminance[(y + sampleY) * imageWidth + x + sampleX]! - backgroundMean;
    covariance += pieceDelta * backgroundDelta;
    pieceVariance += pieceDelta * pieceDelta;
    backgroundVariance += backgroundDelta * backgroundDelta;
    const pieceDx = mask.luminance[index + 1]! - mask.luminance[index - 1]!;
    const pieceDy = mask.luminance[index + mask.width]! - mask.luminance[index - mask.width]!;
    const backgroundIndex = (y + sampleY) * imageWidth + x + sampleX;
    const backgroundDx = backgroundLuminance[backgroundIndex + 1]! - backgroundLuminance[backgroundIndex - 1]!;
    const backgroundDy = backgroundLuminance[backgroundIndex + imageWidth]! - backgroundLuminance[backgroundIndex - imageWidth]!;
    detailProduct += pieceDx * backgroundDx + pieceDy * backgroundDy;
    pieceDetailEnergy += pieceDx * pieceDx + pieceDy * pieceDy;
    backgroundDetailEnergy += backgroundDx * backgroundDx + backgroundDy * backgroundDy;
  }
  const denominator = Math.sqrt(pieceVariance * backgroundVariance);
  if (denominator < 1) return undefined;
  const detailDenominator = Math.sqrt(pieceDetailEnergy * backgroundDetailEnergy);
  return {
    tone: covariance / denominator,
    ...(detailDenominator < 1 ? {} : { detail: detailProduct / detailDenominator }),
  };
}

function locateReferenceDifference(image: PixelImage, reference: PixelImage, mask: NonNullable<GapLocatorInput['pieceMask']>, minimumX: number): GapLocation | undefined {
  if (reference.width !== image.width || reference.height !== image.height || reference.data.length !== image.data.length || mask.alpha.length !== mask.width * mask.height) return undefined;
  const opaqueSamples: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < mask.height; y += 1) for (let x = 0; x < mask.width; x += 1) {
    if (mask.alpha[y * mask.width + x]! > 220) opaqueSamples.push({ x, y });
  }
  if (opaqueSamples.length < 24) return undefined;
  const yRadius = Math.max(4, Math.round(mask.height * .12));
  const minimumY = Math.max(0, Math.round(mask.offsetY) - yRadius);
  const maximumY = Math.min(image.height - mask.height, Math.round(mask.offsetY) + yRadius);
  const candidates: Array<{ x: number; y: number; difference: number; coverage: number; score: number }> = [];
  for (let y = minimumY; y <= maximumY; y += 1) for (let x = minimumX; x + mask.width <= image.width; x += 1) {
    let difference = 0;
    let changed = 0;
    for (const sample of opaqueSamples) {
      const index = ((y + sample.y) * image.width + x + sample.x) * 4;
      const pixelDifference = (Math.abs(image.data[index]! - reference.data[index]!) +
        Math.abs(image.data[index + 1]! - reference.data[index + 1]!) +
        Math.abs(image.data[index + 2]! - reference.data[index + 2]!)) / 3;
      difference += pixelDifference;
      if (pixelDifference >= 25) changed += 1;
    }
    const averageDifference = difference / opaqueSamples.length;
    const coverage = changed / opaqueSamples.length;
    candidates.push({ x, y, difference: averageDifference, coverage, score: averageDifference + coverage * 40 });
  }
  candidates.sort((left, right) => right.score - left.score);
  const best = candidates[0];
  if (best === undefined || best.difference < MINIMUM_REFERENCE_DIFFERENCE || best.coverage < MINIMUM_REFERENCE_COVERAGE) return undefined;
  const competitor = candidates.find((candidate) => Math.hypot(candidate.x - best.x, candidate.y - best.y) >= Math.max(mask.width, mask.height) * .75);
  const competitorScore = Math.max(0, competitor?.score ?? 0);
  const separation = (best.score - competitorScore) / Math.max(best.score, 1);
  if (separation < MINIMUM_REFERENCE_SEPARATION) return undefined;
  const differenceEvidence = Math.min(1, Math.max(0, (best.difference - MINIMUM_REFERENCE_DIFFERENCE) / 35));
  const coverageEvidence = Math.min(1, Math.max(0, (best.coverage - MINIMUM_REFERENCE_COVERAGE) / .55));
  const confidence = Math.min(.96, separation * .45 + differenceEvidence * .3 + coverageEvidence * .25);
  return { x: best.x, y: best.y, width: mask.width, height: mask.height, confidence, score: best.score, method: 'reference-difference' };
}

function locateMaskedGap(image: PixelImage, luminanceMap: Float32Array, gradient: Float32Array, mask: NonNullable<GapLocatorInput['pieceMask']>, minimumX: number): GapLocation | undefined {
  if (mask.width < 20 || mask.height < 20 || mask.alpha.length !== mask.width * mask.height) return undefined;
  const edges = maskEdges(mask);
  if (edges.length < 16) return undefined;
  const hasPieceTexture = mask.luminance?.length === mask.alpha.length;
  const regions = maskRegions(mask);
  const yRadius = Math.max(4, Math.round(mask.height * .12));
  const minimumY = Math.max(1, Math.round(mask.offsetY) - yRadius);
  const maximumY = Math.min(image.height - mask.height - 2, Math.round(mask.offsetY) + yRadius);
  const candidates: Array<{ x: number; y: number; score: number; edgeScore: number; edgeEvidence: number; regionEvidence: number; regionScore?: number; textureScore?: number; detailScore?: number }> = [];
  for (let y = minimumY; y <= maximumY; y += 1) for (let x = minimumX; x + mask.width < image.width - 1; x += 1) {
    const edgeScore = shapeEdgeScore(gradient, image.width, x, y, edges);
    let interiorScore = 0;
    let interiorCount = 0;
    for (let sampleY = 4; sampleY < mask.height - 4; sampleY += 3) for (let sampleX = 4; sampleX < mask.width - 4; sampleX += 3) {
      if (mask.alpha[sampleY * mask.width + sampleX]! <= 20) continue;
      interiorScore += gradient[(y + sampleY) * image.width + x + sampleX]!;
      interiorCount += 1;
    }
    const averageEdgeScore = edgeScore - (interiorCount === 0 ? 0 : interiorScore / interiorCount * .12);
    const texture = hasPieceTexture ? textureCorrelation(luminanceMap, image.width, x, y, mask) : undefined;
    const regionScore = regions === undefined ? undefined : regionContrast(luminanceMap, image.width, x, y, regions);
    candidates.push({
      x,
      y,
      score: averageEdgeScore,
      edgeScore: averageEdgeScore,
      edgeEvidence: 0,
      regionEvidence: 0,
      ...(regionScore === undefined ? {} : { regionScore }),
      ...(texture === undefined ? {} : { textureScore: texture.tone, ...(texture.detail === undefined ? {} : { detailScore: texture.detail }) }),
    });
  }
  if (hasPieceTexture) {
    const indexedTexture = new Map(candidates.map((candidate) => [`${candidate.x}:${candidate.y}`, candidate.textureScore ?? -1]));
    const indexedDetail = new Map(candidates.map((candidate) => [`${candidate.x}:${candidate.y}`, candidate.detailScore ?? -1]));
    const radiusX = Math.max(1, Math.round(mask.width * .04));
    const radiusY = Math.max(1, Math.round(mask.height * .04));
    for (const candidate of candidates) {
      let nearbyTexture = candidate.textureScore ?? -1;
      let nearbyDetail = candidate.detailScore ?? -1;
      for (let offsetY = -radiusY; offsetY <= radiusY; offsetY += 1) for (let offsetX = -radiusX; offsetX <= radiusX; offsetX += 1) {
        const key = `${candidate.x + offsetX}:${candidate.y + offsetY}`;
        nearbyTexture = Math.max(nearbyTexture, indexedTexture.get(key) ?? -1);
        nearbyDetail = Math.max(nearbyDetail, indexedDetail.get(key) ?? -1);
      }
      candidate.textureScore = nearbyTexture;
      candidate.detailScore = nearbyDetail;
    }
  }
  const orderedEdges = candidates.map((candidate) => candidate.edgeScore).sort((left, right) => left - right);
  const edgeBaseline = orderedEdges[Math.floor(orderedEdges.length * .5)] ?? 0;
  const edgeMaximum = orderedEdges.at(-1) ?? edgeBaseline;
  const edgeRange = Math.max(1, edgeMaximum - edgeBaseline);
  const orderedRegions = candidates.map((candidate) => candidate.regionScore ?? 0).sort((left, right) => left - right);
  const regionBaseline = orderedRegions[Math.floor(orderedRegions.length * .5)] ?? 0;
  const regionMaximum = orderedRegions.at(-1) ?? regionBaseline;
  const regionRange = Math.max(1, regionMaximum - regionBaseline);
  for (const candidate of candidates) {
    const normalizedEdge = Math.min(1, Math.max(0, (candidate.edgeScore - edgeBaseline) / edgeRange));
    const edgeAbsolute = Math.min(1, Math.max(0, (candidate.edgeScore - 18) / 60));
    const normalizedRegion = Math.min(1, Math.max(0, ((candidate.regionScore ?? 0) - regionBaseline) / regionRange));
    const regionAbsolute = Math.min(1, Math.max(0, ((candidate.regionScore ?? 0) - 10) / 70));
    candidate.edgeEvidence = Math.sqrt(normalizedEdge * edgeAbsolute);
    candidate.regionEvidence = Math.sqrt(normalizedRegion * regionAbsolute);
    const textureScore = Math.max(0, candidate.textureScore ?? 0);
    const textureEvidenceScore = candidate.detailScore === undefined || candidate.detailScore < 0
      ? textureScore * 60
      : textureScore * 42 + Math.max(0, candidate.detailScore) * 18;
    candidate.score = candidate.edgeEvidence * 30 + textureEvidenceScore + candidate.regionEvidence * 40;
  }
  candidates.sort((left, right) => right.score - left.score);
  const best = candidates[0];
  if (best === undefined) return undefined;
  const competing = candidates.find((candidate) => Math.hypot(candidate.x - best.x, candidate.y - best.y) >= Math.max(mask.width, mask.height) * .75);
  const competitorScore = Math.max(0, competing?.score ?? 0);
  const separation = (best.score - competitorScore) / Math.max(best.score, 1);
  const alignmentRadius = Math.max(3, Math.round(Math.max(mask.width, mask.height) * .1));
  const localEdgeCandidate = candidates
    .filter((candidate) => Math.hypot(candidate.x - best.x, candidate.y - best.y) <= alignmentRadius)
    .reduce((strongest, candidate) => candidate.edgeScore > strongest.edgeScore ? candidate : strongest, best);
  const localEdgeScore = localEdgeCandidate.edgeScore;
  const edgeEvidence = localEdgeCandidate.edgeEvidence;
  const edgeCompetitor = candidates
    .filter((candidate) => Math.hypot(candidate.x - best.x, candidate.y - best.y) >= Math.max(mask.width, mask.height) * .75)
    .reduce((maximum, candidate) => Math.max(maximum, candidate.edgeScore), 0);
  const edgeSeparation = (localEdgeScore - edgeCompetitor) / Math.max(localEdgeScore, 1);
  const textureEvidence = Math.min(1, Math.max(0, ((best.textureScore ?? 0) - .35) / .5));
  const textureCompetitor = candidates
    .filter((candidate) => Math.hypot(candidate.x - best.x, candidate.y - best.y) >= Math.max(mask.width, mask.height) * .75)
    .reduce((maximum, candidate) => Math.max(maximum, candidate.textureScore ?? 0), 0);
  const textureSeparation = best.textureScore === undefined ? 0 : (best.textureScore - textureCompetitor) / Math.max(best.textureScore, .01);
  const detailEvidence = Math.min(1, Math.max(0, ((best.detailScore ?? 0) - .25) / .65));
  const detailCompetitor = candidates
    .filter((candidate) => Math.hypot(candidate.x - best.x, candidate.y - best.y) >= Math.max(mask.width, mask.height) * .75)
    .reduce((maximum, candidate) => Math.max(maximum, candidate.detailScore ?? 0), 0);
  const detailSeparation = best.detailScore === undefined ? 0 : (best.detailScore - detailCompetitor) / Math.max(best.detailScore, .01);
  const regionCompetitor = candidates
    .filter((candidate) => Math.hypot(candidate.x - best.x, candidate.y - best.y) >= Math.max(mask.width, mask.height) * .75)
    .reduce((maximum, candidate) => Math.max(maximum, candidate.regionScore ?? 0), 0);
  const regionSeparation = best.regionScore === undefined ? 0 : ((best.regionScore ?? 0) - regionCompetitor) / Math.max(best.regionScore ?? 0, 1);
  const edgeConfidence = localEdgeScore < 20 ? 0 : Math.max(0, edgeSeparation) * .6 + edgeEvidence * .4;
  const textureConfidence = (best.textureScore ?? 0) < .55 || textureSeparation < .25 ? 0 : textureSeparation * .55 + textureEvidence * .45;
  const detailConfidence = (best.detailScore ?? 0) < .5 || detailSeparation < .25 ? 0 : detailSeparation * .55 + detailEvidence * .45;
  const regionConfidence = (best.regionScore ?? 0) < 25 || regionSeparation < .25 ? 0 : regionSeparation * .55 + best.regionEvidence * .45;
  const evidence = [edgeEvidence, textureEvidence, detailEvidence, best.regionEvidence].sort((left, right) => right - left);
  const combinedConfidence = separation * .6 + evidence[0]! * .4;
  const corroboratedConfidence = evidence[1]! < .35 || separation < .12 ? 0 : evidence[0]! * .55 + evidence[1]! * .45;
  const confidence = Math.min(1, Math.max(edgeConfidence, textureConfidence, detailConfidence, regionConfidence, combinedConfidence, corroboratedConfidence));
  if (hasPieceTexture && (best.textureScore ?? -1) < MINIMUM_TEXTURE_CORRELATION) {
    const shapeComplexity = maskShapeComplexity(mask);
    const shapeCandidates = [...candidates].sort((left, right) => right.edgeEvidence - left.edgeEvidence);
    const shapeBest = shapeCandidates[0];
    if (shapeBest !== undefined && shapeComplexity >= MINIMUM_SHAPE_COMPLEXITY) {
      const shapeCompetitor = shapeCandidates.find((candidate) => Math.hypot(candidate.x - shapeBest.x, candidate.y - shapeBest.y) >= Math.max(mask.width, mask.height) * .75);
      const shapeSeparation = (shapeBest.edgeEvidence - (shapeCompetitor?.edgeEvidence ?? 0)) / Math.max(shapeBest.edgeEvidence, .01);
      const shapeConfidence = shapeSeparation * .6 + shapeBest.edgeEvidence * .4;
      if (shapeBest.edgeEvidence >= MINIMUM_SHAPE_EDGE_EVIDENCE && shapeSeparation >= MINIMUM_SHAPE_EDGE_SEPARATION && shapeConfidence >= MINIMUM_TEXTURE_CORRELATION) {
        const toneCorroboration = Math.min(1, Math.max(0, ((shapeBest.textureScore ?? 0) - .3) / .25));
        const detailCorroboration = Math.min(1, Math.max(0, ((shapeBest.detailScore ?? 0) - .25) / .5));
        const corroboration = Math.max(shapeBest.regionEvidence, toneCorroboration, detailCorroboration);
        const calibratedConfidence = shapeConfidence * .65 + corroboration * .42;
        return { x: shapeBest.x, y: shapeBest.y, width: mask.width, height: mask.height, confidence: Math.min(SHAPE_CONFIDENCE_CAP, calibratedConfidence), score: shapeBest.score, method: 'shape' };
      }
    }
    const geometryCandidates = [...candidates].sort((left, right) => {
      const leftScore = left.edgeEvidence * .55 + left.regionEvidence * .45;
      const rightScore = right.edgeEvidence * .55 + right.regionEvidence * .45;
      return rightScore - leftScore;
    });
    const geometryBest = geometryCandidates[0];
    if (geometryBest === undefined || geometryBest.regionScore === undefined) return undefined;
    const geometryScore = geometryBest.edgeEvidence * .55 + geometryBest.regionEvidence * .45;
    const geometryCompetitor = geometryCandidates.find((candidate) => Math.hypot(candidate.x - geometryBest.x, candidate.y - geometryBest.y) >= Math.max(mask.width, mask.height) * .75);
    const geometryCompetitorScore = geometryCompetitor === undefined ? 0 : geometryCompetitor.edgeEvidence * .55 + geometryCompetitor.regionEvidence * .45;
    const geometrySeparation = (geometryScore - geometryCompetitorScore) / Math.max(geometryScore, 1);
    const geometryBonus = geometryBest.edgeEvidence >= .58 && geometryBest.regionEvidence >= .58 ? .04 : 0;
    const geometryConfidence = geometrySeparation * .6 + geometryScore * .4 + geometryBonus;
    if (geometryBest.edgeEvidence < MINIMUM_GEOMETRY_EVIDENCE || geometryBest.regionEvidence < MINIMUM_GEOMETRY_EVIDENCE || geometrySeparation < MINIMUM_GEOMETRY_SEPARATION || geometryConfidence < MINIMUM_TEXTURE_CORRELATION) return undefined;
    return { x: geometryBest.x, y: geometryBest.y, width: mask.width, height: mask.height, confidence: Math.min(GEOMETRY_CONFIDENCE_CAP, geometryConfidence), score: geometryBest.score, method: 'geometry' };
  }
  if (confidence === 0) return undefined;
  return { x: best.x, y: best.y, width: mask.width, height: mask.height, confidence, score: best.score, method: 'texture' };
}

export function locateSliderGap(input: GapLocatorInput): GapLocation | undefined {
  const { image } = input;
  if (image.width < 120 || image.height < 60 || image.data.length !== image.width * image.height * 4) return undefined;
  const minimumX = Math.max(Math.round(image.width * .18), Math.round(input.minimumX ?? 0));
  if (input.referenceImage !== undefined && input.pieceMask !== undefined) {
    const compared = locateReferenceDifference(image, input.referenceImage, input.pieceMask, minimumX);
    if (compared !== undefined) return compared;
  }
  const gray = luminance(image);
  const gradient = gradientMap(gray, image.width, image.height);
  if (input.pieceMask !== undefined) return locateMaskedGap(image, gray, gradient, input.pieceMask, minimumX);
  const size = Math.max(20, Math.min(Math.round(input.expectedSize), Math.floor(Math.min(image.width, image.height) * .6)));
  if (minimumX + size >= image.width) return undefined;
  const map = integral(gradient, image.width, image.height);
  const grayMap = integral(gray, image.width, image.height);
  const scales = [...new Set([size, Math.max(20, Math.round(size * .85)), Math.max(20, Math.round(size * .74)),
    ...(size > image.height * .4 ? [.4, .32, .26].map((fraction) => Math.max(20, Math.round(image.height * fraction))) : [])])];
  const step = Math.max(1, Math.round(Math.min(...scales) / 12));
  const yRadius = Math.max(10, Math.round(size * .24));
  const minY = input.expectedY === undefined ? 1 : Math.max(1, Math.round(input.expectedY) - yRadius);
  const maxY = input.expectedY === undefined ? image.height - size - 1 : Math.min(image.height - size - 1, Math.round(input.expectedY) + yRadius);
  const candidates: Array<{ x: number; y: number; scale: number; score: number }> = [];
  for (let y = minY; y <= maxY; y += step) {
    for (let x = minimumX; x + size < image.width - 1; x += step) {
      let bestScore = -Infinity;
      let bestScale = size;
      let bestLeft = x;
      let bestTop = y;
      for (const scale of scales) {
        const offset = Math.round((size - scale) / 2);
        const sx = x + offset;
        const sy = y + offset;
        if (sx < 1 || sy < 1 || sx + scale >= image.width - 1 || sy + scale >= image.height - 1) continue;
        const edge = perimeterScore(map, image.width, sx, sy, scale);
        const ringPad = Math.min(4, sx, sy, image.width - (sx + scale), image.height - (sy + scale));
        let contrastBonus = 0;
        if (ringPad >= 2) {
          const innerArea = scale * scale;
          const outerW = scale + ringPad * 2;
          const outerH = scale + ringPad * 2;
          const outerArea = outerW * outerH;
          const innerSum = areaSum(grayMap, image.width, sx, sy, scale, scale);
          const outerSum = areaSum(grayMap, image.width, sx - ringPad, sy - ringPad, outerW, outerH);
          const contrast = Math.abs(innerSum / innerArea - (outerSum - innerSum) / (outerArea - innerArea));
          if (edge >= 6 && contrast >= 14) contrastBonus = Math.min(8, (contrast - 14) * .22);
        }
        const score = edge + contrastBonus;
        if (score <= bestScore) continue;
        bestScore = score;
        bestScale = scale;
        bestLeft = sx;
        bestTop = sy;
      }
      // The matched window can be smaller than the control that suggested the size; report the window,
      // not the guess, so a caller derives the drag from the gap it actually found.
      candidates.push({ x: bestLeft, y: bestTop, scale: bestScale, score: bestScore });
    }
  }
  candidates.sort((left, right) => right.score - left.score);
  const best = candidates[0];
  if (best === undefined || best.score < 8) return undefined;
  const competing = candidates.find((candidate) => Math.hypot(candidate.x - best.x, candidate.y - best.y) >= size * .75);
  const competitorScore = Math.max(0, competing?.score ?? 0);
  const separation = (best.score - competitorScore) / Math.max(best.score, 1);
  const absolute = Math.min(1, Math.max(0, (best.score - 8) / 30));
  const confidence = Math.min(1, Math.max(0, separation * .7 + absolute * .3));
  return { x: best.x, y: best.y, width: best.scale, height: best.scale, confidence, score: best.score, method: 'edge-perimeter' };
}
