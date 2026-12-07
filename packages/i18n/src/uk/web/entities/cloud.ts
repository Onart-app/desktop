/** The Ukrainian words of `web/entities/cloud`: the price of a cloud frame, the month's spending and the states of credit and limits. */
export const cloud = {
  /** A sum as the interface writes it; `amount` is already in digits («0.10»). The cost of a frame is always an estimate. */
  approx: (amount: string): string => `≈ $${amount}`,
  /** What a model is billed by, in a menu row: «$0.025 за кадр». */
  perUnit: (amount: string, unit: 'image' | 'megapixel'): string =>
    `$${amount} ${unit === 'image' ? 'за кадр' : 'за мегапіксель'}`,
  /** What a model whose price is quoted by size is billed by, in a menu row: the least of its quotes, «від $0.041 за кадр». */
  perUnitFrom: (amount: string, unit: 'image' | 'megapixel'): string =>
    `від $${amount} ${unit === 'image' ? 'за кадр' : 'за мегапіксель'}`,
  /** The generate button's tooltip: one frame's price, the frames, and the whole request. */
  frames: (each: string, count: number, total: string): string =>
    count === 1 ? `Кадр ≈ $${each}` : `Кадр ≈ $${each} × ${String(count)} = ≈ $${total}`,
  /** This month's spending, with the limit when one is set. */
  month: (spent: string, limit: string | undefined): string =>
    limit === undefined ? `Цього місяця ≈ $${spent}` : `Цього місяця ≈ $${spent} з $${limit}`,
};
