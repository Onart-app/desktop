import type { cloud as ukSibling } from '../../../uk/web/entities/cloud.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/cloud`. */
export const cloud = {
  approx: (amount: string): string => `≈ $${amount}`,
  perUnit: (amount: string, unit: 'image' | 'megapixel'): string =>
    `$${amount} per ${unit === 'image' ? 'image' : 'megapixel'}`,
  perUnitFrom: (amount: string, unit: 'image' | 'megapixel'): string =>
    `from $${amount} per ${unit === 'image' ? 'image' : 'megapixel'}`,
  frames: (each: string, count: number, total: string): string =>
    count === 1 ? `Frame ≈ $${each}` : `Frame ≈ $${each} × ${String(count)} = ≈ $${total}`,
  month: (spent: string, limit: string | undefined): string =>
    limit === undefined ? `This month ≈ $${spent}` : `This month ≈ $${spent} of $${limit}`,
} satisfies Words<typeof ukSibling>;
