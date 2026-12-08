/**
 * `models.install` over the «Дифузія» world: a finetune of the fake Hugging Face is installed by one press, lands pinned and verified,
 * lists like any model, and «Видалити» takes only what the install brought. What the verdict, the record and the scan skip decide is
 * core's and infra's own tests.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { startCatalog, useDiffusionWorld } from './testing/diffusion-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { safetensorsBytes } from './testing/safetensors.ts';
import { whole } from './testing/world/local-scene.ts';
import { waitFor } from '@onart/contracts/testing';

import type { Catalog } from './testing/diffusion-world.ts';
import type { FakeRepo } from './testing/fake-hf.ts';

useDiffusionWorld();

const GB12 = 12_288;
const REPO = 'acme/sketch-xl';

/** The finetune as the fake hub holds it; `sha` moves the repo on to another commit. */
const finetune = (sha?: string): FakeRepo => ({
  id: REPO,
  pipelineTag: 'text-to-image',
  tags: ['text-to-image'],
  downloads: 100,
  ...(sha === undefined ? {} : { sha }),
  files: { 'model.safetensors': safetensorsBytes(whole(2), 'weights') },
});

/** A studio whose hub lists the finetune and has read it: its row, the commit it was read at. */
const readStudio = async () => {
  const studio = await startCatalog({ gpuMb: GB12, minModelBytes: 100, deletionWindowMs: 5 });
  studio.add([finetune()]);
  const rowOf = async () =>
    (await studio.client.models.catalog({ filters: { memory: 'all' } })).items.find(
      (item) => item.hub?.repo === REPO && item.hub.state === 'runs',
    );
  await waitFor(async () => (await rowOf()) !== undefined, 'the finetune to be read');
  const row = await rowOf();
  const revision = row?.hub?.revision ?? '';
  return { studio, id: row?.id ?? '', revision };
};

const placeOf = (studio: Catalog): string =>
  join(studio.root, 'checkpoints', 'hf', 'acme', 'sketch-xl');
const recordsOf = (studio: Catalog): string => join(studio.dataDir, 'catalog', 'installs');

const installed = async (studio: Catalog, id: string, revision: string) => {
  await studio.client.models.install({ repo: REPO, revision });
  await waitFor(
    async () => (await studio.client.models.list()).some((model) => model.id === id),
    'the checkpoint to land',
  );
};

describe('models.install', () => {
  it('queues the file of a runnable finetune, and once it has landed lists the model once, unverified, with no row of his own for the file', async () => {
    const { studio, id, revision } = await readStudio();

    const result = await studio.client.models.install({ repo: REPO, revision });

    expect(result.id).toBe(id);
    expect(result.queued.map((file) => file.target)).toEqual([id]);
    await waitFor(
      async () => (await studio.client.models.list()).some((model) => model.id === id),
      'the checkpoint to land',
    );
    expect(existsSync(join(placeOf(studio), 'model.safetensors'))).toBe(true);
    const rows = (await studio.client.models.catalog({ filters: { memory: 'all' } })).items.filter(
      (item) => item.id === id || item.source === 'local',
    );
    expect(rows.map((row) => [row.id, row.source, row.verified, row.installed])).toEqual([
      [id, 'hub', false, 'complete'],
    ]);
    // a stranger's file wears no crown: no review stands behind it
    const [listed] = await studio.client.models.files({ models: [id] });
    const own = listed?.files.find((file) => file.variant?.origin === 'community');
    expect(own?.variant).toMatchObject({ default: true, recommended: false });
    // the repo's page opened by its id is the model's page now
    const page = await studio.client.models.detail({ id, repo: REPO });
    expect(page).toMatchObject({ id, source: 'hub', verified: false });
    expect(page.hub).toBeUndefined();
  });

  it('refuses a press on a repo that moved on after its page was read, and writes nothing', async () => {
    const { studio, revision } = await readStudio();
    studio.add([finetune('f'.repeat(40))]);

    const refusal = await refusalOf(studio.client.models.install({ repo: REPO, revision }));

    expect(refusal.data).toMatchObject({ reason: 'stale' });
    expect((await studio.client.models.downloads()).downloads).toEqual([]);
    expect(existsSync(recordsOf(studio))).toBe(false);
  });

  it('leaves nothing of an install whose file fails: no record, no folder, and the repo is a row of the list again', async () => {
    const studio = await startCatalog({ gpuMb: GB12, minModelBytes: 100 });
    // listed bigger than its bytes: the download ends on the size check
    studio.add([{ ...finetune(), sizes: { 'model.safetensors': 9_000 } }]);
    const rowOf = async () =>
      (await studio.client.models.catalog({ filters: { memory: 'all' } })).items.find(
        (item) => item.hub?.repo === REPO && item.hub.state === 'runs',
      );
    await waitFor(async () => (await rowOf()) !== undefined, 'the finetune to be read');
    const searched = async () =>
      (
        await studio.client.models.catalog({
          search: 'sketch',
          filters: { memory: 'all', provider: ['huggingface'] },
        })
      ).items.find((item) => item.card === REPO);
    const before = await searched();
    expect(before?.hub).toMatchObject({ repo: REPO, state: 'runs' });
    const revision = before?.hub?.revision ?? '';

    await studio.client.models.install({ repo: REPO, revision });

    // the row stands as a model while its record is held, and as the repo once the failed install has ended it
    await waitFor(
      () =>
        studio
          .events('models.download')
          .some((event) => 'state' in event.data && event.data.state === 'failed'),
      'the download to fail',
    );
    await waitFor(
      async () => (await rowOf()) !== undefined,
      'the record of the failed install to end',
    );
    expect(existsSync(recordsOf(studio)) ? readdirSync(recordsOf(studio)) : []).toEqual([]);
    expect(existsSync(join(studio.root, 'checkpoints', 'hf'))).toBe(false);
    // a search answers the same fields as before the press
    expect(await searched()).toEqual(before);
  });

  it('leaves no record and no folder of an install that was deleted, once its undo window has ended', async () => {
    const { studio, id, revision } = await readStudio();
    await studio.client.settings.set({ paths: { models: studio.root } });
    await installed(studio, id, revision);

    await studio.client.models.delete({ id });

    await waitFor(() => readdirSync(recordsOf(studio)).length === 0, 'the record to end');
    expect(existsSync(join(studio.root, 'checkpoints', 'hf'))).toBe(false);
  });

  it('deletes only the file the install brought and its record, and a file of his beside it stays', async () => {
    const { studio, id, revision } = await readStudio();
    // the folder the studio downloads into is the one the delete may take from
    await studio.client.settings.set({ paths: { models: studio.root } });
    await installed(studio, id, revision);
    const his = [
      join(placeOf(studio), 'his.safetensors'),
      join(studio.root, 'checkpoints', 'own.safetensors'),
    ];
    mkdirSync(placeOf(studio), { recursive: true });
    for (const file of his) {
      writeFileSync(file, 'his bytes');
    }

    await studio.client.models.delete({ id });

    expect(existsSync(join(placeOf(studio), 'model.safetensors'))).toBe(false);
    expect(his.map((file) => existsSync(file))).toEqual([true, true]);
    await waitFor(() => readdirSync(recordsOf(studio)).length === 0, 'the record to end');
  });
});
