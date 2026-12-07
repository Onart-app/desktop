import { describe, expect, it } from 'vitest';

import { graftDeletes } from '../testing/delete-studio.ts';
import {
  BF16,
  fakeModelsStudio,
  INT4,
  INT8,
  missingTargets,
  presentIn,
  QWEN,
} from '../testing/models-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { fileRow, openSection, useModelsHarness } from './models-harness.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { ModelsStudio } from '../testing/models-studio.ts';

useModelsHarness();

const DELETE = '[data-testid="diffusion-card-file-delete"]';

/** Two diffusion quants on disk in the studio's root, a third one downloading. */
function studioWithDownload(): ModelsStudio {
  const listing = missingTargets().map((target) => ({
    ...target,
    files: target.files.map((one) =>
      one.role === 'diffusion' && one.variant?.id !== INT4
        ? { ...one, status: presentIn(one.name, one.folder) }
        : one,
    ),
  }));
  const studio = fakeModelsStudio(listing);
  studio.send(QWEN, 'diffusion', 'downloading', { variant: INT4, received: 100 });
  return studio;
}

/** `models.downloads` answers the files the fake keeps as downloading, and counts its reads. */
function answerDownloads(studio: ModelsStudio): { reads: () => number } {
  let reads = 0;
  const holder = studio.gallery.studio;
  const client = holder.client as unknown as Record<string, Record<string, unknown>>;
  holder.client = {
    ...client,
    models: {
      ...client.models,
      downloads: () => {
        reads += 1;
        return Promise.resolve({
          downloads: studio.targets.flatMap((target) =>
            target.files.flatMap((one) =>
              one.download === undefined
                ? []
                : [
                    {
                      catalog: 'models',
                      target: target.id,
                      role: one.role,
                      ...(one.variant === undefined ? {} : { variant: one.variant.id }),
                      name: one.name,
                      ...one.download,
                    },
                  ],
            ),
          ),
        });
      },
    },
  } as unknown as StudioClient;
  return { reads: () => reads };
}

describe('«Видалити» of a file in «Файли»', () => {
  it('deletes a quant while another quant of the model downloads', async () => {
    const studio = studioWithDownload();
    const log = graftDeletes(studio.gallery.studio, 'models', {
      deleted: () => undefined,
      undone: () => undefined,
    });
    const { reads } = answerDownloads(studio);
    await openSection(studio);
    // the chain is known: the downloading quant shows its own stop
    await until(() => {
      expect(reads()).toBeGreaterThan(0);
      expect(
        fileRow('diffusion', INT4).querySelector('[data-testid$="file-cancel"]'),
      ).not.toBeNull();
    });
    const trash = fileRow('diffusion', BF16).querySelector(DELETE);
    expect(trash?.getAttribute('aria-disabled')).not.toBe('true');
    click(trash as HTMLElement);
    await until(() => {
      expect(log.deletes).toHaveLength(1);
    });
    expect(log.deletes[0]).toMatchObject({ model: QWEN });
    expect(fileRow('diffusion', INT8).querySelector(DELETE)).not.toBeNull();
  });
});
