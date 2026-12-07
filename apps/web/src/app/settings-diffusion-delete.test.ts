import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { graftDeletes } from '../testing/delete-studio.ts';
import { ZIMAGE, fakeDiffusionStudio } from '../testing/diffusion-fixtures.ts';
import { fakeJob } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import {
  openDiffusion,
  openModel,
  rowsAre,
  toastButton,
  toasts,
  useDiffusionHarness,
} from './diffusion-harness.ts';
import { click } from './gallery-harness.ts';
import { find, onPage } from './settings-harness.ts';

useDiffusionHarness();

const ROWS = ['flux-schnell', 'z-image-turbo', 'sd3.5-large', 'anima', 'qwen-image-2.1'];

/** The studio with Z-Image-Turbo on disk, its card open, and `models.delete` / `deleteFile` / `undoDelete` that only log. */
async function openInstalledCard(jobs: Parameters<typeof fakeJob>[0][] = []) {
  const studio = fakeDiffusionStudio();
  studio.gallery.jobs = jobs.map((job) => fakeJob(job));
  const log = graftDeletes(studio.gallery.studio, 'models', {
    deleted: () => undefined,
    undone: () => undefined,
  });
  await openDiffusion(studio);
  await rowsAre(ROWS);
  await openModel(ZIMAGE);
  await until(() => {
    expect(find('[data-testid="diffusion-files"]')).not.toBeNull();
  });
  return { studio, log };
}

describe('«Видалити» on an installed model’s page', () => {
  it('deletes at once from the status row, toasts «Модель видалено» and «Скасувати» sends the hold back', async () => {
    const { log } = await openInstalledCard();
    click(onPage('[data-testid="diffusion-delete"]'));
    await until(() => {
      expect(log.deletes).toEqual([{ id: ZIMAGE }]);
    });
    expect(toasts()).toContain(`${w().web.features.modelDelete.modelDeleted}${w().common.undo}`);
    click(toastButton('Модель видалено'));
    await until(() => {
      expect(log.undone).toEqual(['hold_0000000000000001']);
    });
  });

  it('keeps «Видалити» in the status row of a model that is only partly here (own weights on disk, the VAE missing)', async () => {
    const studio = fakeDiffusionStudio({ zimageVaeMissing: true });
    const log = graftDeletes(studio.gallery.studio, 'models', {
      deleted: () => undefined,
      undone: () => undefined,
    });
    await openDiffusion(studio);
    await rowsAre(ROWS);
    await openModel(ZIMAGE);
    await until(() => {
      expect(find('[data-testid="diffusion-install"]')).not.toBeNull();
    });
    expect(find('[data-testid="diffusion-installed-row"]')).not.toBeNull();
    click(onPage('[data-testid="diffusion-delete"]'));
    await until(() => {
      expect(log.deletes).toEqual([{ id: ZIMAGE }]);
    });
  });

  it('is disabled with «Іде генерація» while a queued job uses the model, and a press deletes nothing', async () => {
    const { log } = await openInstalledCard([{ model: ZIMAGE, state: 'queued' }]);
    const button = onPage('[data-testid="diffusion-delete"]');
    await until(() => {
      expect(button.getAttribute('aria-label')).toBe(
        `${w().common.delete}: ${w().web.features.modelDelete.busyReason}`,
      );
    });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    click(button);
    expect(log.deletes).toEqual([]);
  });

  it('deletes one file from its row in «Файли» with «Файл видалено»', async () => {
    const { log } = await openInstalledCard();
    click(onPage('[data-testid="diffusion-card-file-delete"]'));
    await until(() => {
      expect(log.deletes).toHaveLength(1);
    });
    expect(log.deletes[0]).toMatchObject({
      model: ZIMAGE,
      path: expect.stringMatching(/^diffusion_models\/z_image_turbo_bf16[^/]*$/) as string,
    });
    expect(toasts()).toContain(`${w().web.features.modelDelete.fileDeleted}${w().common.undo}`);
  });

  it('asks «Видалити назавжди?» once for a file the Recycle Bin cannot hold, and «Видалити» deletes it again for good with «Скасувати» in the toast', async () => {
    const { log } = await openInstalledCard();
    log.refuse({
      code: 'CONFLICT',
      data: { reason: 'recycle-too-big', files: ['z_image_turbo_bf16.safetensors'], bytes: 12e9 },
    });
    click(onPage('[data-testid="diffusion-card-file-delete"]'));
    await until(() => {
      expect(document.body.textContent).toContain(w().web.features.modelDelete.forGoodTitle);
    });
    expect(log.deletes).toHaveLength(1);
    expect(toasts()).toEqual([]);

    click(onPage('[data-testid="confirm-action"]'));
    await until(() => {
      expect(log.deletes).toHaveLength(2);
    });
    expect(log.deletes[1]).toMatchObject({ model: ZIMAGE, forGood: true });
    await until(() => {
      expect(toasts().join()).toContain(w().web.features.modelDelete.fileDeleted);
    });
  });

  it('says in the toast how many shared files stayed and who holds them', async () => {
    const { log } = await openInstalledCard();
    log.answer = {
      kept: [
        { name: 'ae.safetensors', by: ['FLUX.1 schnell'], why: 'shared' },
        { name: 'clip_l.safetensors', by: ['FLUX.1 schnell'], why: 'shared' },
      ],
    };
    click(onPage('[data-testid="diffusion-delete"]'));
    await until(() => {
      expect(toasts().join()).toContain(
        w().web.features.modelDelete.keptShared(2, 'FLUX.1 schnell'),
      );
    });
  });
});
