import { common } from '../../../common.ts';

/** The Ukrainian words of `web/shared/lib/catalog-query`: the words of the values every catalog's filter fields hold. */
export const catalogQuery = {
  /** The «Памʼять» select every catalog with a memory fit shares. */
  memory: { vram: 'Лише VRAM', 'vram-ram': 'VRAM і RAM', all: common.all } as Readonly<
    Record<string, string>
  >,
  /** The «18+» select of «LoRA». */
  adult: { hide: 'Без 18+', show: 'З 18+', only: 'Лише 18+' } as Readonly<Record<string, string>>,
  /** The five licence ids of a diffusion model: what the weights allow. */
  licenses: {
    yes: 'Комерційна',
    no: 'Некомерційна',
    restricted: 'З обмеженнями',
    // License filter value: the pictures it makes may be sold, the model itself may not.
    outputs: 'Комерційні кадри',
    unknown: 'Не перевірена',
  } as Readonly<Record<string, string>>,
  /** The size classes. */
  sizes: {
    '<2.5B': '< 2,5B',
    '<5B': '< 5B',
    '<10B': '< 10B',
    '<16B': '< 16B',
    '<40B': '< 40B',
    '40B+': '≥ 40B',
  } as Readonly<Record<string, string>>,
  /** A file of the user's own, as its card says it. */
  localProvider: 'Свій файл',
  /** The name of the provider field: the head's choice and the filter popover's field. */
  providerLabel: 'Джерело',
};
