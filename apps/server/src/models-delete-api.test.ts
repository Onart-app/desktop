/**
 * `models.delete`, `models.deleteFile` and `models.undoDelete` over the model world: temp roots. A model's files go to the holding folder and back byte for byte (the boundary tables are core's
 * and the holding folder's own tests), one file of «Файли» can go alone, and after the window the hashes and the variant choice that named the file
 * are gone.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CLIENT_HEADER, CONFIRMED_HEADER, CONFIRMED_VALUE } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  DIFFUSION,
  DIFFUSION_INT4,
  fileOf,
  MODEL,
  OTHER_MODEL,
  originsOf,
  otherModel,
  put,
  qwen,
  startStudio,
  tree,
  useModelWorld,
  VAE,
  world,
} from './testing/model-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { waitFor } from '@onart/contracts/testing';
import { clientFor } from './testing/studio-world.ts';

useModelWorld();

const putAll = (root: string): void => {
  put(root, DIFFUSION);
  put(root, DIFFUSION_INT4);
  put(root, VAE);
};

describe('models.delete', () => {
  it('moves every file of the model aside, lists it as missing, and undo restores the bytes', async () => {
    putAll(world.writableRoot);
    const { client, eventsOf } = await startStudio();
    const before = tree(world.writableRoot);
    const bytes = readFileSync(join(world.writableRoot, 'diffusion_models', DIFFUSION.name));

    const done = await client.models.delete({ id: MODEL });

    expect(done.removed.map((file) => file.name).sort()).toEqual(
      [DIFFUSION.name, DIFFUSION_INT4.name, VAE.name].sort(),
    );
    expect(done.freedBytes).toBe(
      DIFFUSION.content.length + DIFFUSION_INT4.content.length + VAE.content.length,
    );
    expect(done.kept).toEqual([]);
    expect(existsSync(join(world.writableRoot, 'diffusion_models', DIFFUSION.name))).toBe(false);
    expect(fileOf(await client.models.files({ models: [MODEL] }), MODEL, 'vae')?.status.state).toBe(
      'missing',
    );
    // the delete tells the views; so does the variant pick, once it has looked again (it may be told more than once)
    expect(eventsOf('models.files').map((event) => event.data)).toContainEqual({ models: [MODEL] });
    expect(eventsOf('models.download')).toEqual([]);

    await client.models.undoDelete({ holdId: done.holdId });

    expect(tree(world.writableRoot)).toEqual(before);
    expect(
      readFileSync(join(world.writableRoot, 'diffusion_models', DIFFUSION.name)).equals(bytes),
    ).toBe(true);
    expect(fileOf(await client.models.files({ models: [MODEL] }), MODEL, 'vae')?.status.state).toBe(
      'present',
    );
  });

  it('deletes one file of «Файли» alone', async () => {
    putAll(world.writableRoot);
    const { client } = await startStudio();

    // the path is under the root, as `models.files` lists it (an absolute one names no file)
    const here = join(world.writableRoot, 'diffusion_models', DIFFUSION_INT4.name);
    const absolute = { model: MODEL, root: world.writableRoot, path: here };
    expect((await refusalOf(client.models.deleteFile(absolute))).code).toBe('NOT_FOUND');
    const done = await client.models.deleteFile({
      model: MODEL,
      root: world.writableRoot,
      path: `diffusion_models/${DIFFUSION_INT4.name}`,
    });

    expect(done.removed).toEqual([
      { name: DIFFUSION_INT4.name, bytes: DIFFUSION_INT4.content.length },
    ]);
    expect(existsSync(join(world.writableRoot, 'diffusion_models', DIFFUSION.name))).toBe(true);
    expect(existsSync(join(world.writableRoot, 'vae', VAE.name))).toBe(true);
  });

  it('ends the download record of a file the studio removes once the window has passed', async () => {
    put(world.writableRoot, VAE);
    const { client, downloads } = await startStudio({}, { windowMs: 5 });
    await client.models.download({ targets: [MODEL] });
    await waitFor(
      () =>
        downloads().some((event) => event.name === DIFFUSION.name && event.state === 'downloaded'),
      'the diffusion file',
    );
    expect(originsOf().map((row) => row.path)).toEqual([`diffusion_models/${DIFFUSION.name}`]);

    await client.models.delete({ id: MODEL });
    await waitFor(() => originsOf().length === 0, 'the record of the removed file to end');

    expect(existsSync(join(world.writableRoot, 'diffusion_models', DIFFUSION.name))).toBe(false);
  });

  it('after the window forgets the hashes of the files and a variant choice that named one', async () => {
    putAll(world.writableRoot);
    const { client } = await startStudio({}, { windowMs: 5 });
    await client.settings.set({ models: { variants: { [MODEL]: { diffusion: 'int4' } } } });
    await client.models.files();
    const hashes = join(world.dataDir, 'cache', 'models.json');
    expect(readFileSync(hashes, 'utf8')).toContain(DIFFUSION_INT4.name.toLowerCase());

    await client.models.delete({ id: MODEL });
    await waitFor(
      async () =>
        !existsSync(join(world.writableRoot, '.onart-deleted')) &&
        (await client.settings.get()).models.variants[MODEL]?.diffusion === undefined,
      'the purge',
    );

    expect(readFileSync(hashes, 'utf8')).not.toContain(DIFFUSION_INT4.name.toLowerCase());
  });
});

describe('models.delete with a download on the chain', () => {
  it('keeps the shared VAE for a model whose download is queued, and refuses the model that is downloading itself', async () => {
    put(world.writableRoot, DIFFUSION);
    put(world.writableRoot, VAE);
    world.slow = true; // the queued file never lands
    const { client } = await startStudio({ manifests: [qwen(), otherModel()] });
    await client.models.download({ files: [{ target: OTHER_MODEL, role: 'diffusion' }] });

    const done = await client.models.delete({ id: MODEL });

    expect(done.removed.map((file) => file.name)).toEqual([DIFFUSION.name]);
    expect(done.kept).toEqual([{ name: VAE.name, by: ['Other'], why: 'shared' }]);
    expect(existsSync(join(world.writableRoot, 'vae', VAE.name))).toBe(true);
    await client.models.undoDelete({ holdId: done.holdId });

    const refused = await refusalOf(client.models.delete({ id: OTHER_MODEL }));
    expect(refused.code).toBe('CONFLICT');
    expect(refused.data).toMatchObject({ reason: 'downloading' });
    // a file of the model that is not on the chain is not stopped by the download: the shared VAE stays because Qwen needs it
    const file = await refusalOf(
      client.models.deleteFile({
        model: OTHER_MODEL,
        root: world.writableRoot,
        path: `vae/${VAE.name}`,
      }),
    );
    expect(file.data).toMatchObject({ reason: 'nothing-to-delete' });
    expect(existsSync(join(world.writableRoot, 'vae', VAE.name))).toBe(true);
  });

  it('deletes a file of a model while another file of it downloads', async () => {
    put(world.writableRoot, DIFFUSION);
    put(world.writableRoot, VAE);
    world.slow = true;
    const { client } = await startStudio();
    await client.models.download({
      files: [{ target: MODEL, role: 'diffusion', variant: 'int4' }],
    });

    const done = await client.models.deleteFile({
      model: MODEL,
      root: world.writableRoot,
      path: `diffusion_models/${DIFFUSION.name}`,
    });

    expect(done.removed.map((file) => file.name)).toEqual([DIFFUSION.name]);
  });

  it('refuses a model with one variant on the chain although another variant of it is installed', async () => {
    put(world.writableRoot, DIFFUSION);
    put(world.writableRoot, VAE);
    world.slow = true;
    const { client } = await startStudio();
    // int8 is installed; asking for int4 queues it and it trickles
    await client.models.download({
      files: [{ target: MODEL, role: 'diffusion', variant: 'int4' }],
    });
    const refused = await refusalOf(client.models.delete({ id: MODEL }));
    expect(refused.data).toMatchObject({ reason: 'downloading' });
  });
});

describe('a file he placed by hand', () => {
  it('goes to the Recycle Bin for his own window and is refused to an agent, who was even given the word', async () => {
    // not the pinned bytes: the file is his, not a download of the studio
    const mine = put(world.writableRoot, DIFFUSION, Buffer.from('my own weights'));
    const { client, url } = await startStudio({}, { windowMs: 5 });
    const input = {
      model: MODEL,
      root: world.writableRoot,
      path: `diffusion_models/${DIFFUSION.name}`,
    };
    const agent = clientFor(url, {
      [CLIENT_HEADER]: 'cli',
      [CONFIRMED_HEADER]: CONFIRMED_VALUE,
    });

    expect((await refusalOf(agent.models.deleteFile(input))).code).toBe('FORBIDDEN');
    expect(existsSync(mine)).toBe(true);
    expect(world.recycler.recycled).toEqual([]);

    await client.models.deleteFile(input);
    await waitFor(() => world.recycler.recycled.length === 1, 'the window to end');

    // the bin was asked from the file's own place, and nothing of the hold is left
    expect(existsSync(mine)).toBe(true);
    expect(existsSync(join(world.writableRoot, '.onart-deleted'))).toBe(false);
  });

  it('too big for the bin: refused until he confirms, then deleted for good at the window’s end; an agent is FORBIDDEN even with the word', async () => {
    const mine = put(world.writableRoot, DIFFUSION, Buffer.from('my own weights'));
    world.recycler.limit = 1;
    const { client, url } = await startStudio({}, { windowMs: 5 });
    const input = {
      model: MODEL,
      root: world.writableRoot,
      path: `diffusion_models/${DIFFUSION.name}`,
    };
    const agent = clientFor(url, {
      [CLIENT_HEADER]: 'cli',
      [CONFIRMED_HEADER]: CONFIRMED_VALUE,
    });

    expect((await refusalOf(agent.models.deleteFile({ ...input, forGood: true }))).code).toBe(
      'FORBIDDEN',
    );
    expect((await refusalOf(client.models.deleteFile(input))).data).toMatchObject({
      reason: 'recycle-too-big',
    });
    expect(existsSync(mine)).toBe(true);

    await client.models.deleteFile({ ...input, forGood: true });
    await waitFor(
      () => !existsSync(join(world.writableRoot, '.onart-deleted')),
      'the window to end',
    );

    expect(existsSync(mine)).toBe(false);
    expect(world.recycler.recycled).toEqual([]);
  });
});

describe('who may delete', () => {
  it('asks an agent client for the user’s word first, and deletes nothing', async () => {
    const file = put(world.writableRoot, DIFFUSION);
    const { url } = await startStudio();
    const agent = clientFor(url, { [CLIENT_HEADER]: 'cli' });

    const refused = await refusalOf(agent.models.delete({ id: MODEL }));

    expect(refused.code).toBe('CONFIRM_NEEDED');
    expect(existsSync(file)).toBe(true);
  });
});

describe('models.revealFile', () => {
  it('shows the file at its absolute path, answers NOT_FOUND for one that is not on disk, and never opens Explorer for an agent', async () => {
    const file = put(world.writableRoot, DIFFUSION);
    const revealed: string[] = [];
    const { client, url } = await startStudio({}, undefined, undefined, {
      reveal: (path) => {
        revealed.push(path);
        return Promise.resolve();
      },
    });
    const input = {
      kind: 'diffusion' as const,
      model: MODEL,
      root: world.writableRoot,
      path: `diffusion_models/${DIFFUSION.name}`,
    };

    const shown = await client.models.revealFile(input);

    expect(revealed).toEqual([file]);
    expect(shown.path.win).toBe(file);
    const gone = await refusalOf(
      client.models.revealFile({ ...input, path: 'diffusion_models/none.safetensors' }),
    );
    expect(gone.code).toBe('NOT_FOUND');
    const agent = clientFor(url, { [CLIENT_HEADER]: 'cli' });
    await refusalOf(agent.models.revealFile(input));
    expect(revealed).toEqual([file]);
  });
});
