/**
 * The acts on a card on a studio started on port 0 with its own data dir and the stub engine, over real rows and
 * files: a trash takes the whole card or one version, a restore brings it back or lets a version leave it, a purge keeps the
 * deleted version's row as the history's stub, and a project delete leaves no file of its versions. The rules are core's tests.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { SubmitResultSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { edit, ended, generate, useProjectsWorld } from './testing/projects-world.ts';

import type { Client } from './testing/studio-world.ts';
import type { Frame, Project } from '@onart/contracts';

const world = useProjectsWorld();

/** A card of three frames: a generated base, its 2048 and a tint edit of that, the last one the main; oldest first. */
const cardOfThree = async (client: Client, project: Project): Promise<[Frame, Frame, Frame]> => {
  const [base] = await generate(client, project, [1]);
  if (base === undefined) {
    throw new Error('the stub made no frame');
  }
  const pp = SubmitResultSchema.parse(
    await client.postprocess.run({ kind: 'upscale-2048', frameId: base.id }),
  );
  await ended(client, pp.turnId, 1);
  const [second] = (await client.frames.list({ turnId: pp.turnId })).items;
  const { version: third } = await edit(client, project, second ?? base, { asVersion: true });
  if (second === undefined || third === undefined) {
    throw new Error('the stub made no version');
  }
  return [base, second, third];
};

/** The statuses of the rows of the card of `id`, oldest first. */
const statuses = async (client: Client, id: Frame['id']): Promise<string[]> =>
  (await client.frames.versions({ id })).items.map(
    (row) => `${row.status}${row.main === false ? '/version' : '/main'}`,
  );

describe('the acts on a card, over the wire', () => {
  it('trashes a card whole and a version alone, restores both, and lets a version leave a card that is in the trash', async () => {
    const { client } = await world.start();
    const project = await client.projects.add({
      slug: 'cards',
      outputRoot: join(world.base, 'gallery', 'cards'),
    });
    const [base, second, third] = await cardOfThree(client, project);

    await client.frames.trash({ ids: [third.id] });

    expect(await statuses(client, third.id)).toEqual([
      'trashed/version',
      'trashed/version',
      'trashed/main',
    ]);
    // one tile in the trash for the whole card, and a trashed row names the card it went with
    const tiles = await client.frames.list({ projectId: project.id, trashed: true });
    expect(tiles.items.map((one) => [one.id, one.versionCount])).toEqual([[third.id, 3]]);
    expect((await client.frames.get({ id: second.id })).trashedFrom).toMatchObject({ card: true });

    await client.frames.restore({ ids: [third.id] });
    expect(await statuses(client, third.id)).toEqual([
      'active/version',
      'active/version',
      'active/main',
    ]);

    // the main alone: the card goes to its base, the edit waits in the trash as a tile of its own
    await client.frames.trash({ ids: [third.id], versionOnly: true });
    expect(
      (await client.frames.list({ projectId: project.id })).items.map((one) => one.id),
    ).toEqual([second.id]);
    const alone = await client.frames.list({ projectId: project.id, trashed: true });
    expect(alone.items.map((one) => one.id)).toEqual([third.id]);
    // deleted for good, a version keeps its row: the history shows the stub
    await expect(client.frames.purge({ ids: [third.id] })).resolves.toEqual({
      purged: 1,
      ids: [third.id],
    });
    expect(await statuses(client, base.id)).toEqual([
      'active/version',
      'active/main',
      'purged/version',
    ]);

    // a version restored from a card that is in the trash leaves it for a card of its own
    await client.frames.trash({ ids: [second.id] });
    await client.frames.restore({ ids: [base.id] });
    const left = await client.frames.get({ id: base.id });
    expect(left).toMatchObject({ status: 'active' });
    expect(left.cardId).toMatch(/^crd_/);
    expect(left).not.toHaveProperty('main');
    expect(await statuses(client, second.id)).toEqual(['trashed/main', 'purged/version']);
  });

  it('leaves no file of a card’s versions when its project is deleted', async () => {
    const { studio, client } = await world.start();
    const root = join(world.base, 'gallery', 'cards');
    const project = await client.projects.add({ slug: 'cards', outputRoot: root });
    const [base, second, third] = await cardOfThree(client, project);
    // a version trashed alone waits in the trash for «Відновити»; the other two are active rows
    await client.frames.trash({ ids: [second.id] });
    for (const frame of [base, third]) {
      const preview = await fetch(`${studio.url}/files/${frame.id}?w=256`);
      expect(preview.status).toBe(200);
      await preview.arrayBuffer();
    }
    const trashed = await client.frames.get({ id: second.id });
    const files = [base, third].flatMap((frame) => [
      frame.files.image.win,
      frame.files.sidecar.win,
    ]);
    expect(files.every(existsSync)).toBe(true);

    const result = await client.projects.delete({ id: project.id, purge: true });

    expect(result).toMatchObject({ frames: 2 });
    expect(files.some(existsSync)).toBe(false);
    expect(existsSync(trashed.files.image.win)).toBe(true);
    expect(existsSync(join(world.dataDir, 'cache', 'thumbs', `${third.id}_256.webp`))).toBe(false);
    expect(existsSync(root)).toBe(false);
  });
});
