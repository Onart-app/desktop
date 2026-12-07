import { pageRow } from '../../shared/ui/index.ts';
import { catalogContext, rowView } from './catalog-view.ts';

import type { DiffusionDetail } from '@onart/contracts';
import type { CatalogRow } from '../../shared/ui/index.ts';

/**
 * The card the model's page opens with (before it the page drew a facts row): the card the catalog's list draws for the model — the
 * name, its marks (judged with the reading its own answer carries), the tags in the list's slots — as `pageRow` shows it: no button and no size (the status row under the card says the size of the model).
 */
export function pageCard(detail: DiffusionDetail): CatalogRow {
  return pageRow({
    id: detail.id,
    name: detail.label,
    title: detail.id,
    ...rowView(detail, catalogContext(detail)),
    word: null,
    hint: undefined,
    size: '',
    action: null,
    label: '',
  });
}

/**
 * The pictures of the card's strip: the catalog's thumbnail first (when the model has one and the card does not list it again), then the pictures of
 * the Hugging Face card. Each is the studio's `/hub/images/<key>` path.
 */
export function cardPictures(detail: DiffusionDetail): { thumb: string; prompt?: string }[] {
  const own = detail.thumb === undefined ? [] : [{ thumb: detail.thumb }];
  const rest = detail.images
    .filter((image) => image.thumb !== detail.thumb)
    .map((image) => ({
      thumb: image.thumb,
      ...(image.prompt === undefined ? {} : { prompt: image.prompt }),
    }));
  return [...own, ...rest];
}

/** The URL of the model's card on Hugging Face (the head's link), or undefined for a model with no card repo. */
export const cardUrl = (detail: Pick<DiffusionDetail, 'card'> | undefined): string | undefined =>
  detail?.card === undefined ? undefined : `https://huggingface.co/${detail.card}`;
