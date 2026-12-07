import { describe, expect, it } from 'vitest';

import { isFrameAction, requestlessAction } from '../../features/frame-actions/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { previewMenuEntries } from './preview-menu.ts';

import { flatMenu, menuLabels } from '../../testing/menu-flat.ts';

import type { FrameActionId } from '../../features/frame-actions/index.ts';
import type { MenuEntry } from '../../shared/ui/index.ts';

const labels = menuLabels;
/** The action ids of a menu's rows, folders' rows included, in order. */
const values = (entries: readonly MenuEntry[]): string[] =>
  flatMenu(entries).flatMap((entry) =>
    typeof entry !== 'string' && 'value' in entry ? [entry.value] : [],
  );
const rows = w().web.features.frameActions.rows;
const common = w().common;

describe('previewMenuEntries', () => {
  it('draws «Правити ділянку» after «Правити» only where the panel model can, and never in the trash', () => {
    const plain = labels(previewMenuEntries(undefined, true));
    expect(plain).not.toContain(common.editArea);
    const able = labels(previewMenuEntries(undefined, true, false, { canInpaint: true }));
    expect(able.indexOf(common.editArea)).toBe(able.indexOf(rows.edit) + 1);
    const trash = labels(
      previewMenuEntries(undefined, true, false, { trash: { canPurge: true }, canInpaint: true }),
    );
    expect(trash).not.toContain(common.editArea);
  });

  it('offers «Прибрати з добірки» after «До добірки…» in a collection’s own view only, both without a key', () => {
    const plain = previewMenuEntries(undefined, true);
    expect(labels(plain)).not.toContain(rows.uncollect);
    const inside = previewMenuEntries(undefined, true, false, { inCollection: true });
    const listed = labels(inside);
    expect(listed.indexOf(rows.uncollect)).toBe(listed.indexOf(rows.collect) + 1);
    const withKey = inside.filter(
      (entry) =>
        typeof entry !== 'string' &&
        'value' in entry &&
        (entry.value === 'collect' || entry.value === 'uncollect') &&
        'kbd' in entry,
    );
    expect(withKey).toEqual([]);
  });

  it('has no collection rows in the trash or in the anonymous session', () => {
    const trash = labels(previewMenuEntries(undefined, true, false, { trash: { canPurge: true } }));
    const session = labels(previewMenuEntries(undefined, true, false, { anonymous: true }));
    for (const listed of [trash, session]) {
      expect(listed).not.toContain(rows.collect);
    }
  });

  it('hides the whole-frame detail where the model cannot, and keeps «Ділянки…» in the same folder', () => {
    const cannot = labels(previewMenuEntries(undefined, false));
    expect(cannot).not.toContain(rows.detailWhole);
    expect(cannot).toContain(rows.detailAreas);
    const can = labels(previewMenuEntries(undefined, true));
    expect(can).toContain(rows.detailWhole);
  });

  it('fills the thumb of the vote the open frame carries', () => {
    const icon = (vote: 'like' | 'dislike' | undefined, value: string) =>
      previewMenuEntries(vote, true).find(
        (entry) => typeof entry !== 'string' && 'value' in entry && entry.value === value,
      );
    expect(icon('like', 'like')).toMatchObject({ icon: 'thumb-up-filled' });
    expect(icon('like', 'dislike')).toMatchObject({ icon: 'thumb-down' });
    expect(icon('dislike', 'dislike')).toMatchObject({ icon: 'thumb-down-filled' });
  });

  it('offers «Згенерувати ще раз» on a frame with a request and not on one a procedure made', () => {
    expect(labels(previewMenuEntries(undefined, true))).toContain(rows.variants);
    expect(labels(previewMenuEntries(undefined, true, false, { hasRequest: false }))).not.toContain(
      rows.variants,
    );
  });

  it('is the trash menu for a trashed frame: «Відновити», then red «Видалити назавжди», no like or references', () => {
    const entries = previewMenuEntries(undefined, true, false, { trash: { canPurge: true } });
    expect(values(entries).slice(-2)).toEqual(['restore', 'purge']);
    expect(entries.at(-1)).toMatchObject({ value: 'purge', danger: true, icon: 'delete-forever' });
    for (const live of ['like', 'dislike', 'ref', 'trash']) {
      expect(values(entries), live).not.toContain(live);
    }
  });

  it("ends a session frame's menu with «Видалити» on the phone as on the PC", () => {
    for (const phone of [false, true]) {
      const entries = previewMenuEntries(undefined, true, phone, { anonymous: true });
      expect(entries.at(-1)).toMatchObject({ value: 'trash', label: common.delete, danger: true });
    }
    expect(labels(previewMenuEntries(undefined, true, true))).not.toContain(common.delete);
  });

  it('gives a guest on the network «Відновити» only', () => {
    const listed = labels(
      previewMenuEntries(undefined, true, false, { trash: { canPurge: false } }),
    );
    expect(listed.at(-1)).toBe(common.restore);
    expect(listed).not.toContain(rows.purge);
  });

  it('drops the picture copy where the page has no clipboard for pictures, and the 2048 row on a big frame', () => {
    const limits = { canCopyImage: false, canUpscale: false };
    const entries = labels(previewMenuEntries(undefined, true, false, limits));
    expect(entries).not.toContain(rows.copyImage);
    expect(entries).not.toContain(rows.upscale);
    expect(entries).toContain(rows.cutout);
    expect(
      labels(previewMenuEntries(undefined, true, false, { trash: { canPurge: true }, ...limits })),
    ).not.toContain(rows.copyImage);
  });

  it('is the menu of an uploaded picture: every row that needs a request goes, in the trash too', () => {
    // a folder whose rows all go goes with them, so the walk reads the actions alone
    const actions = (entries: readonly MenuEntry[]): FrameActionId[] =>
      values(entries).filter(isFrameAction);
    const needsRequest = (value: FrameActionId): boolean => requestlessAction(value) === null;
    for (const trash of [null, { canPurge: true }]) {
      const generated = actions(previewMenuEntries(undefined, false, false, { trash }));
      const uploaded = actions(
        previewMenuEntries(undefined, false, false, { trash, hasRequest: false }),
      );
      expect(generated.some(needsRequest)).toBe(true);
      expect(uploaded).toEqual(generated.filter((value) => !needsRequest(value)));
    }
  });
});
