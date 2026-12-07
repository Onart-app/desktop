import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { frameMenuEntries } from './frame-menu.ts';
import { nextFavorite } from './use-favorite.ts';

const rowWords = (): ReturnType<typeof w>['web']['features']['frameActions']['rows'] =>
  w().web.features.frameActions.rows;

describe('the «Обране» row of the frame menu', () => {
  const row = (count: number, allFavorite: boolean) =>
    frameMenuEntries(count, { allLiked: false, allDisliked: false, allFavorite }).find(
      (e) => typeof e !== 'string' && 'value' in e && e.value === 'favorite',
    );

  it('adds while a selected frame is not a favourite, and takes out when all are', () => {
    expect(row(1, false)).toMatchObject({ label: rowWords().favoriteOn, icon: 'favorite' });
    expect(row(2, false)).toMatchObject({
      label: `${rowWords().favoriteOn} (2)`,
      icon: 'favorite',
    });
    expect(row(2, true)).toMatchObject({
      label: `${rowWords().favoriteOff} (2)`,
      icon: 'favorite-filled',
    });
  });

  it('is nextFavorite’s toggle: a mixed selection puts everything in', () => {
    expect(nextFavorite([false, false])).toBe(true);
    expect(nextFavorite([true, false])).toBe(true);
    expect(nextFavorite([true, true])).toBe(false);
  });
});

describe('the collection rows of the frame menu', () => {
  const labels = (options: Parameters<typeof frameMenuEntries>[1], count = 1): string[] =>
    frameMenuEntries(count, options).flatMap((e) =>
      typeof e !== 'string' && 'label' in e ? [e.label] : [],
    );
  const plain = { allLiked: false, allDisliked: false };

  it('«До добірки…» is in every normal menu and says how many frames it acts on; «Прибрати з добірки» only inside a collection', () => {
    expect(labels(plain)).toContain(rowWords().collect);
    expect(labels(plain, 3)).toContain(`${rowWords().collect} (3)`);
    expect(labels(plain)).not.toContain(rowWords().uncollect);
    expect(labels({ ...plain, inCollection: true })).toContain(rowWords().uncollect);
  });

  it('is not in the anonymous session’s menu', () => {
    expect(labels({ ...plain, anonymous: true })).not.toContain(rowWords().collect);
  });
});
