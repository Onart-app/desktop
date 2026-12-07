import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PresetSaveResultSchema, PresetSchema, SavedProfileSchema } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { RunningStudio, StudioApp } from './create-app.ts';
import type { ApiContract } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

const QWEN = 'qwen-image-2.1';
const VALUES = { steps: 25, cfg: 1, cfgWithNegative: 2.5, longSide: 1024 };

let dataDir: string;
const apps: StudioApp[] = [];

const startStudio = async (): Promise<{ client: Client; studio: RunningStudio }> => {
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu });
  apps.push(app);
  const studio = await app.start();
  return { client: clientFor(studio.url), studio };
};

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-library-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

describe('profiles.*', () => {
  it('saves, lists per model, renames and deletes the user’s profiles, and announces each change', async () => {
    const { client, studio } = await startStudio();
    expect(await client.profiles.list({})).toEqual([]);

    const mine = SavedProfileSchema.parse(
      await client.profiles.save({ model: QWEN, name: 'My portrait', values: VALUES }),
    );
    await client.profiles.save({ model: 'stub', name: 'Stub fast', values: VALUES });
    expect(mine).toMatchObject({ model: QWEN, name: 'My portrait', values: VALUES });

    expect((await client.profiles.list({ model: QWEN })).map((p) => p.name)).toEqual([
      'My portrait',
    ]);
    expect(await client.profiles.list({})).toHaveLength(2);

    const renamed = await client.profiles.rename({ id: mine.id, name: 'Portrait 2' });
    expect(renamed.name).toBe('Portrait 2');
    expect(await client.profiles.delete({ id: mine.id })).toEqual({ id: mine.id });
    expect((await client.profiles.list({})).map((p) => p.name)).toEqual(['Stub fast']);

    const events = studio.events.readAfter(0).filter((e) => e.type === 'library.changed');
    expect(events.map((e) => e.data)).toEqual([
      { kind: 'profiles' },
      { kind: 'profiles' },
      { kind: 'profiles' },
      { kind: 'profiles' },
    ]);
  });
});

describe('profiles.* judge their values by the model’s ranges', () => {
  it('refuses a value outside the range with a typed answer, on a save and on an update, and takes one inside', async () => {
    const { client } = await startStudio();
    const mine = await client.profiles.save({ model: QWEN, name: 'Mine', values: VALUES });

    const save = await refusalOf(
      client.profiles.save({ model: QWEN, name: 'Far', values: { ...VALUES, steps: 10_001 } }),
    );
    const update = await refusalOf(
      client.profiles.update({ id: mine.id, values: { ...VALUES, longSide: 8192 } }),
    );

    expect(save.code).toBe('INVALID_INPUT');
    expect(save.data).toMatchObject({
      key: 'profiles',
      model: QWEN,
      field: 'steps',
      reason: 'range',
    });
    expect(update.data).toMatchObject({ key: 'profiles', field: 'longSide', reason: 'range' });
    expect(await client.profiles.list({})).toEqual([mine]);

    const inside = { ...VALUES, steps: 60, longSide: 2048 };
    expect((await client.profiles.update({ id: mine.id, values: inside })).values).toEqual(inside);
  });
});

describe('presets.*', () => {
  it('has the built-in negatives seeded, each built-in with a plain ASCII text, and no saved prompt', async () => {
    const { client } = await startStudio();
    const negatives = (await client.presets.list({ kind: 'negative' })).map((p) =>
      PresetSchema.parse(p),
    );
    expect(negatives.length).toBeGreaterThan(0);
    expect(new Set(negatives.map((p) => p.name)).size).toBe(negatives.length);
    expect(negatives.every((p) => p.builtin && /^[\x20-\x7e]+$/.test(p.text))).toBe(true);
    expect(await client.presets.list({ kind: 'prompt' })).toEqual([]);
  });

  it('saves with an automatic name, does not add the same text twice and survives a restart', async () => {
    const first = await startStudio();
    const saved = PresetSaveResultSchema.parse(
      await first.client.presets.save({
        kind: 'prompt',
        text: 'A red fox in the snow, soft light',
      }),
    );
    expect(saved.duplicate).toBe(false);
    expect(saved.preset).toMatchObject({ name: 'red fox snow', builtin: false });

    const again = await first.client.presets.save({
      kind: 'prompt',
      text: '  a RED fox\nin the snow, soft  light ',
    });
    expect(again).toEqual({ preset: saved.preset, duplicate: true });
    expect(await first.client.presets.list({ kind: 'prompt' })).toEqual([saved.preset]);
    expect(
      (
        await first.client.presets.save({
          kind: 'negative',
          text: 'blurry,  LOW quality, jpeg artifacts, noise, banding, oversharpened, watermark, signature, logo, cropped',
        })
      ).duplicate,
    ).toBe(true);

    await apps.pop()?.stop();
    const second = await startStudio();
    expect(await second.client.presets.list({ kind: 'prompt' })).toEqual([saved.preset]);
    expect(await second.client.presets.list({ kind: 'negative' })).toHaveLength(7);
  });

  it('names a text with no word of its own by the caller’s fallback, else by the English word', async () => {
    const { client } = await startStudio();
    const named = PresetSaveResultSchema.parse(
      await client.presets.save({ kind: 'style', text: '!!!', fallback: 'Stijl' }),
    );
    const plain = PresetSaveResultSchema.parse(
      await client.presets.save({ kind: 'style', text: '???' }),
    );
    expect(named.preset.name).toBe('Stijl');
    expect(plain.preset.name).toBe('Style');
  });
  it('keeps a project’s styles apart: its own first, the global ones after, an unknown project refused', async () => {
    const { client } = await startStudio();
    const project = await client.projects.add({
      slug: 'series',
      outputRoot: join(dataDir, 'projects', 'series'),
    });
    await client.presets.save({ kind: 'style', text: 'global ink' });
    const own = (
      await client.presets.save({ kind: 'style', projectId: project.id, text: 'series watercolor' })
    ).preset;

    expect(own).toMatchObject({ kind: 'style', projectId: project.id });
    expect(
      (await client.presets.list({ kind: 'style', projectId: project.id })).map((p) => p.text),
    ).toEqual(['series watercolor', 'global ink']);
    expect((await client.presets.list({ kind: 'style' })).map((p) => p.text)).toEqual([
      'global ink',
    ]);
    await expect(
      client.presets.save({ kind: 'style', projectId: 'prj_zzzzzzzzzz', text: 'x' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('counts a project’s saved text as something it holds: the undo of its add does not delete it', async () => {
    const { client } = await startStudio();
    const project = await client.projects.add({
      slug: 'series',
      outputRoot: join(dataDir, 'projects', 'series'),
    });
    await client.presets.save({ kind: 'style', projectId: project.id, text: 'series watercolor' });

    await expect(client.projects.delete({ id: project.id, ifEmpty: true })).rejects.toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'not-empty' },
    });
  });

  it('renames, reorders and deletes the user’s own presets, and announces the kind', async () => {
    const { client, studio } = await startStudio();
    const [general, people, ...rest] = await client.presets.list({ kind: 'negative' });
    if (general === undefined || people === undefined) {
      throw new Error('no seeded negatives');
    }
    const mine = (await client.presets.save({ kind: 'negative', text: 'extra fingers' })).preset;
    const other = (await client.presets.save({ kind: 'negative', text: 'foggy sky' })).preset;

    expect((await client.presets.rename({ id: mine.id, name: 'Fingers' })).name).toBe('Fingers');
    const ordered = await client.presets.reorder({ kind: 'negative', ids: [other.id, people.id] });
    expect(ordered.map((p) => p.id)).toEqual([
      other.id,
      people.id,
      general.id,
      ...rest.map((p) => p.id),
      mine.id,
    ]);
    expect(await client.presets.delete({ id: mine.id })).toEqual({ id: mine.id });
    expect((await client.presets.list({ kind: 'negative' })).map((p) => p.id)).toEqual([
      other.id,
      people.id,
      general.id,
      ...rest.map((p) => p.id),
    ]);

    expect(
      studio.events
        .readAfter(0)
        .filter((e) => e.type === 'library.changed')
        .map((e) => e.data),
    ).toEqual(Array.from({ length: 5 }, () => ({ kind: 'negative' })));
  });
});
