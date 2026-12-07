/**
 * The start-up reconcile of file moves over a studio on port 0 with its own data dir and the stub engine: a frame's move was
 * cut after its image reached the trash and before its row was written, the studio stopped; the next start puts the image back
 * where the row names it and clears the mark, so the frame can be served and acted on again.
 */
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { basename, join } from 'node:path';

import { CLIENT_HEADER } from '@onart/contracts';
import { openStudioDatabase, systemClock } from '@onart/infra';
import { describe, expect, it } from 'vitest';

import { generate, useProjectsWorld } from './testing/projects-world.ts';

const world = useProjectsWorld();

/** Writes the mark of a trash cut short into the stopped studio's database, the way `markMove` writes it. */
const markCutTrash = (
  dataDir: string,
  id: string,
  mark: { image: string; sidecar: string; from: { image: string; sidecar: string } },
): void => {
  const database = openStudioDatabase({ file: join(dataDir, 'studio.db'), clock: systemClock });
  try {
    database.db
      .prepare(`UPDATE frames SET data = json_set(data, '$.moving', json(?)) WHERE id = ?`)
      .run(JSON.stringify(mark), id);
  } finally {
    database.close();
  }
};

describe('a file move a crash cut short (the reconcile at start)', () => {
  it('puts the image back where its row names it, and the frame can be served and acted on again', async () => {
    const first = await world.start();
    const project = await first.client.projects.add({
      slug: 'fern',
      outputRoot: join(world.base, 'gallery', 'fern'),
    });
    const [frame] = await generate(first.client, project, [1]);
    if (frame === undefined) {
      throw new Error('the stub made no frame');
    }
    await world.stopAll();
    const { image, sidecar } = { image: frame.files.image.win, sidecar: frame.files.sidecar.win };
    const trash = join(world.base, 'gallery', '_trash');
    mkdirSync(trash, { recursive: true });
    const inTrash = join(trash, basename(image));
    renameSync(image, inTrash);
    markCutTrash(world.dataDir, frame.id, {
      image: inTrash,
      sidecar: join(trash, basename(sidecar)),
      from: { image, sidecar },
    });
    expect(existsSync(image)).toBe(false);

    const { studio, client } = await world.start();

    expect(existsSync(image)).toBe(true);
    expect(existsSync(inTrash)).toBe(false);
    const served = await fetch(`${studio.url}/files/${frame.id}`, {
      headers: { [CLIENT_HEADER]: 'web' },
    });
    expect(served.status).toBe(200);
    await expect(client.frames.trash({ ids: [frame.id] })).resolves.toBeDefined();
  });
});
