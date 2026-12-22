/**
 * Character pairs a reader is likely to confuse, as the single source for the training generator and
 * the benchmark probes.
 *
 * A family is unordered: it names two shapes that share a skeleton under one typeface, not a
 * direction to write them. Order inside the tuple only says which glyph the generator labels first.
 *
 * Most pairs are structural under one face: the same square, narrow waist that draws `S` also draws
 * `s`, and a reader has to use case rather than shape. `s`/`5`, `o`/`0`, and `O`/`U` come from the
 * same collision, measured in the Phase 1a glyph probe at 0.87–1.00 confidence. `A`/`n`, `n`/`h`,
 * `A`/`4`, and `U`/`V` are the cross-case and cross-class pairs the reported sites read wrong.
 *
 * `1`/`l`/`I` is deliberately absent: the DejaVu faces that dominate the font list draw `I` and `l`
 * as the same stem, so a forced pair would be an undecidable label. The model would be taught to
 * memorise rather than to read.
 */
export type ConfusionFamily = readonly [string, string];

export const CONFUSION_FAMILIES: readonly ConfusionFamily[] = [
  ['0', 'O'],
  ['5', 'S'],
  ['s', 'S'],
  ['s', '5'],
  ['o', '0'],
  ['O', 'U'],
  ['2', 'Z'],
  ['8', 'B'],
  ['6', 'b'],
  ['9', 'g'],
  ['o', 'D'],
  ['A', 'n'],
  ['n', 'h'],
  ['A', '4'],
  ['U', 'V'],
];

/** Whether two characters form one confusion family, in either order. */
export function hasConfusionPair(left: string, right: string): boolean {
  return CONFUSION_FAMILIES.some(([first, second]) => (
    (first === left && second === right) || (first === right && second === left)
  ));
}

/** Every family a character participates in, so a sampler can walk outward from one glyph. */
export function confusionFamiliesFor(character: string): readonly ConfusionFamily[] {
  return CONFUSION_FAMILIES.filter(([first, second]) => first === character || second === character);
}
