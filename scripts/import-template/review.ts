/**
 * Parses the hand-written `entries/<id>/review.json` of one committed entry: the check of the fields the seed
 * entries are rebuilt from. The shape is core's `Review`.
 */
import type { Review } from '../../packages/core/src/template-catalog/index.ts';

const isString = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const isInt = (value: unknown): boolean => Number.isInteger(value);

/** The fields every review needs and what makes each right. */
const CHECKS: readonly [string, (review: Partial<Review>) => boolean][] = [
  ['id', (r) => isString(r.id)],
  ['label', (r) => isString(r.label)],
  ['short', (r) => isString(r.short)],
  ['template', (r) => isString(r.template)],
  ['maker', (r) => isString(r.maker)],
  ['card', (r) => isString(r.card)],
  ['rank', (r) => isInt(r.rank) && (r.rank ?? -1) >= 0],
  ['defaultsSource', (r) => r.defaultsSource === 'template' || r.defaultsSource === 'card'],
  ['license', (r) => isString(r.license?.name) && isString(r.license.commercial)],
  ['limits', (r) => [r.limits?.minSide, r.limits?.maxSide, r.limits?.multipleOf].every(isInt)],
  [
    'limits.maxPixels (an integer within minSide² to maxSide², with maxPixelsSource an https page)',
    (r) => {
      const { limits, maxPixelsSource } = r;
      if (limits?.maxPixels === undefined) {
        return true;
      }
      return (
        isInt(limits.maxPixels) &&
        limits.maxPixels >= limits.minSide ** 2 &&
        limits.maxPixels <= limits.maxSide ** 2 &&
        isString(maxPixelsSource) &&
        maxPixelsSource.startsWith('https://')
      );
    },
  ],
  [
    'skipSiblings',
    (r) =>
      r.skipSiblings === undefined ||
      (Array.isArray(r.skipSiblings) && r.skipSiblings.every((name) => typeof name === 'string')),
  ],
  [
    'advanced.steps / advanced.cfg',
    (r) => Array.isArray(r.advanced?.steps) && (r.advanced.cfg as readonly number[]).length === 3,
  ],
];

/** Parses a `review.json`; throws a message naming the first missing or wrong field. */
export function parseReview(json: unknown): Review {
  if (json === null || typeof json !== 'object') {
    throw new Error('review.json: the file is missing or wrong');
  }
  const review = json as Partial<Review>;
  for (const [field, right] of CHECKS) {
    if (!right(review)) {
      throw new Error(`review.json: ${field} is missing or wrong`);
    }
  }
  return review as Review;
}
