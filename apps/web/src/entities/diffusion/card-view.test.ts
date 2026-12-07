import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { demoCatalog, detailOf } from '../../testing/diffusion-catalog.ts';
import { cardPictures, cardUrl, pageCard } from './card-view.ts';

import type { DiffusionDetail } from '@onart/contracts';

const detail = (id = 'flux-schnell', patch: Partial<DiffusionDetail> = {}): DiffusionDetail => {
  const found = detailOf(demoCatalog(), [], id, {});
  if (found === undefined) {
    throw new Error(`no ${id}`);
  }
  return { ...found, ...patch };
};

describe('pageCard', () => {
  it('draws no mark when the fit is not known and leaves a missing parameter count’s slot empty', () => {
    const card = pageCard(detail('anima', { fit: 'unknown', params: undefined }));
    expect(card.marks.filter((mark) => mark.icon === 'fit')).toEqual([]);
    expect(card.facts.map((fact) => fact.slot)).toEqual([2, 3, 4, 5]);
    expect(card.facts[1]?.text).toBe(w().web.shared.lib.catalogQuery.licenses.outputs);
  });
});

describe('cardPictures and cardUrl', () => {
  it('puts the catalog’s thumbnail first, then the card’s pictures, once each, at most eight', () => {
    const one = detail();
    const pictures = cardPictures(one);
    expect(pictures[0]?.thumb).toBe(one.thumb);
    expect(pictures).toHaveLength(3);
    expect(pictures[2]?.prompt).toBe('a lighthouse at dusk');
    const again = cardPictures({
      ...one,
      images: [{ thumb: one.thumb ?? '', original: 'https://huggingface.co/x.webp' }] as never,
    });
    expect(again).toHaveLength(1);
    const many = Array.from({ length: 8 }, (_, at) => ({
      thumb: `/hub/images/${String(at).padStart(32, '0')}`,
      original: 'https://huggingface.co/x.webp',
    }));
    expect(cardPictures({ ...one, images: many })).toHaveLength(8);
  });

  it('links to the card repo only for a model that has one', () => {
    expect(cardUrl(detail())).toBe('https://huggingface.co/black-forest-labs/FLUX.1-schnell');
    expect(cardUrl(detail('hidream-i1'))).toBeUndefined();
    expect(cardUrl(undefined)).toBeUndefined();
  });
});
