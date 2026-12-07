import type { LoraEntry, LoraRecommendation } from '@onart/contracts';

/** What `loras.recommended` answers for a LoRA the studio has no entry for: it states nothing and holds no trigger word. */
const silent = (name: string): LoraRecommendation => ({
  name,
  triggerWords: [],
  triggerSource: null,
});

/**
 * The `loras.*` procedures the parameters panel calls over a fake studio's data: the catalog, what each LoRA recommends (`recommended`,
 * by name) and the folder it opens (counted).
 */
export function paramsLorasApi(studio: {
  loras: LoraEntry[];
  recommended: Record<string, Partial<LoraRecommendation>>;
  folderOpened: number;
}) {
  return {
    list: () => Promise.resolve(structuredClone(studio.loras)),
    recommended: ({ name }: { name: string }) =>
      Promise.resolve({ ...silent(name), ...structuredClone(studio.recommended[name] ?? {}) }),
    openFolder: () => {
      studio.folderOpened += 1;
      return Promise.resolve({ path: { win: 'E:\\loras', wsl: '/mnt/e/loras' } });
    },
  };
}
