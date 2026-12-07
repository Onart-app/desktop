import type { PromptDetail, PromptDetailInput } from '@onart/contracts';

/** The one area `prompt.detail` answers by default. */
export const DETAIL_BOUNDS = { x: 64, y: 96, width: 256, height: 256 } as const;

/** What `prompt.detail` answers by default: one entry, for {@link DETAIL_BOUNDS}. */
export const detailApi = (input: PromptDetailInput): Promise<PromptDetail> =>
  Promise.resolve({
    areas: [{ bounds: { ...DETAIL_BOUNDS }, positive: `area of ${input.frameId}` }],
  });
