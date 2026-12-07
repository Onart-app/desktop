import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { FLUX, fakeDiffusionStudio } from '../testing/diffusion-fixtures.ts';
import { gib, QWEN } from '../testing/models-studio.ts';
import {
  inRow,
  maybeInRow,
  openDiffusion,
  rowsAre,
  rowText,
  toastButton,
  toasts,
  useDiffusionHarness,
} from './diffusion-harness.ts';
import { click } from './gallery-harness.ts';
import { pastSettle } from '../testing/settle.ts';
import { until } from '../testing/until.ts';

useDiffusionHarness();

const ROWS = ['flux-schnell', 'z-image-turbo', 'sd3.5-large', 'anima', 'qwen-image-2.1'];
const word = (id: string): string => maybeInRow(id, 'diffusion-word')?.textContent.trim() ?? '';

describe('a catalog row’s download', () => {
  it('queues the model’s chosen files by target, then follows the events: «у черзі» → «N %» → the white check', async () => {
    const studio = fakeDiffusionStudio();
    await openDiffusion(studio);
    await rowsAre(ROWS);
    const before = studio.catalogCalls.length;
    // the row's button drops a press within 400 ms of its state's change, by the clock; the test moves the clock past it
    pastSettle();
    click(inRow(FLUX, 'diffusion-download'));
    await until(() => {
      expect(studio.downloads).toEqual([{ targets: [FLUX] }]);
    });
    // the listing joins the models of the catalog once they are queued: its words and × take the row over
    await until(() => {
      expect(word(FLUX)).toBe(w().web.entities.diffusion.slot.queued);
    });
    expect(maybeInRow(FLUX, 'diffusion-cancel')).not.toBeNull();
    expect(maybeInRow(FLUX, 'diffusion-download')).toBeNull();

    studio.progress(FLUX, 'diffusion', gib(5.95));
    await until(() => {
      expect(word(FLUX)).toMatch(/^\d+%$/);
    });
    expect(maybeInRow(FLUX, 'diffusion-cancel')).not.toBeNull();

    studio.finish(FLUX, 'diffusion');
    studio.finish(FLUX, 'vae');
    // the ends read the catalog again: the row is installed, with the size of its whole set
    await until(() => {
      expect(maybeInRow(FLUX, 'diffusion-installed')).not.toBeNull();
    });
    expect(studio.catalogCalls.length).toBeGreaterThan(before);
    expect(word(FLUX)).toBe('');
    expect(rowText(FLUX, 'diffusion-size')).toBe('12,2GB');
  });

  it('stops the queue from the ×, with the toast that puts the files back', async () => {
    const studio = fakeDiffusionStudio();
    await openDiffusion(studio);
    await rowsAre(ROWS);
    pastSettle();
    click(inRow(FLUX, 'diffusion-download'));
    await until(() => {
      expect(maybeInRow(FLUX, 'diffusion-cancel')).not.toBeNull();
    });
    pastSettle();
    click(inRow(FLUX, 'diffusion-cancel'));
    await until(() => {
      expect(studio.cancels()).toBe(1);
    });
    // the × names its model: it never stops what other rows are fetching
    expect(studio.cancelInputs).toEqual([{ target: FLUX }]);
    await until(() => {
      expect(toasts().some((toast) => toast.startsWith(w().web.entities.downloads.stopped))).toBe(
        true,
      );
    });
    await until(() => {
      expect(maybeInRow(FLUX, 'diffusion-download')).not.toBeNull();
    });
    expect(toastButton(w().web.entities.downloads.stopped)).not.toBeNull();
  });

  it('stops only the model of the row whose × was pressed', async () => {
    const studio = fakeDiffusionStudio();
    await openDiffusion(studio);
    await rowsAre(ROWS);
    pastSettle();
    click(inRow(FLUX, 'diffusion-download'));
    await until(() => {
      expect(maybeInRow(FLUX, 'diffusion-cancel')).not.toBeNull();
    });
    pastSettle();
    click(inRow(QWEN, 'diffusion-download'));
    await until(() => {
      expect(maybeInRow(QWEN, 'diffusion-cancel')).not.toBeNull();
    });
    pastSettle();
    click(inRow(FLUX, 'diffusion-cancel'));
    await until(() => {
      expect(maybeInRow(FLUX, 'diffusion-download')).not.toBeNull();
    });
    expect(studio.cancelInputs).toEqual([{ target: FLUX }]);
    expect(maybeInRow(QWEN, 'diffusion-cancel')).not.toBeNull();
  });
});
