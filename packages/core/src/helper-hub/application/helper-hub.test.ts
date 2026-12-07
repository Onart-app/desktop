import { HelperListInputSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { fakeCommit, fakeSha } from '../../hub/testing/index.ts';
import {
  BLOB,
  GOOD_URL,
  PAIR_AFTER,
  PAIR_BEFORE,
  REMACRI,
  TREE_COMMIT,
  local,
  page,
  world,
} from '../testing/catalog-world.ts';

import { pickFrom } from './catalog.ts';

import type { HelperDownloadPlan } from './plan-download.ts';
import type { FitModel } from '../domain/decoders.ts';
import type { HelperKind, HelpersSettings } from '@onart/contracts';

describe('the helper catalog', () => {
  it('lays the folders over the lists: a hand-placed copy of a listed file is its row, an unknown file a row of its own, each deletable on his act', async () => {
    const { catalog, folders, origins } = world();
    await catalog.snapshot(); // the lists are in the cache (a list answers from it)
    folders.files.push(
      local('4x_Remacri.pth', { bytes: 100, sha256: REMACRI }), // a seed file, proved by its pinned hash
      local('4x_Good.pth', { bytes: 500 }), // listed, nothing proves it is ours
      local('mine.pth', { bytes: 9 }), // nothing lists it
    );
    const rows = (await catalog.list(page({ kind: ['upscaler'] }, true))).items;
    const row = (file: string) => rows.find((one) => one.file === file);
    expect(row('4x_Remacri.pth')).toMatchObject({
      removable: true,
      crown: true,
      state: { state: 'present', name: '4x_Remacri.pth' },
    });
    expect(row('4x_Good.pth')).toMatchObject({
      name: '4x Good',
      removable: true,
      state: { state: 'present', byHand: true },
    });
    expect(row('mine.pth')).toMatchObject({
      name: 'mine',
      source: 'local',
      removable: true,
      state: { byHand: true },
    });

    // once an origin names the listed file by its hash, it is the studio's
    origins.put({
      sha256: fakeSha('good'),
      kind: 'upscaler',
      folder: 'upscale_models',
      file: '4x_Good.pth',
      bytes: 500,
      source: 'openmodeldb',
      url: GOOD_URL,
    });
    folders.files[1] = local('4x_Good.pth', { bytes: 500, sha256: fakeSha('good') });
    const again = (await catalog.list(page({ kind: ['upscaler'] }, true))).items;
    expect(again.find((one) => one.file === '4x_Good.pth')).toMatchObject({ removable: true });
    expect((await catalog.disks()).find((disk) => disk.file === '4x_Good.pth')).toMatchObject({
      owned: true,
      sha256: fakeSha('good'),
    });
  });

  it('names each row’s provider by where its list comes from, and the provider choice narrows the list and counts each provider', async () => {
    const { catalog, folders } = world();
    await catalog.snapshot(); // the lists are in the cache (a list answers from it)
    folders.files.push(local('mine.pth', { bytes: 9 }));
    const rows = (await catalog.list(page({}))).items;
    const providerOf = (file: string) => rows.find((one) => one.file === file)?.provider;
    // a seed row takes its page's host; an OpenModelDB upscaler whose file sits on GitHub is OpenModelDB's
    expect(providerOf('4x_Remacri.pth')).toBe('openmodeldb');
    expect(providerOf('4x_Good.pth')).toBe('openmodeldb');
    expect(providerOf('taesd_decoder.pth')).toBe('github');
    expect(providerOf('hf/o/spandrel/x2.pth')).toBe('huggingface');
    expect(providerOf('mine.pth')).toBe('local');

    const github = await catalog.list(page({ provider: ['github'] }));
    expect(github.items.map((row) => row.file).toSorted()).toEqual([
      'taef1_decoder.pth',
      'taesd_decoder.pth',
      'taesdxl_decoder.pth',
    ]);
    const both = await catalog.list(page({ provider: ['github', 'local'] }));
    expect(both.total).toBe(4);

    const [facet] = await catalog.facets({
      filters: {},
      installed: false,
      narrow: '',
      field: 'provider',
    });
    const counted = Object.fromEntries(facet?.values.map((one) => [one.value, one.count]) ?? []);
    expect(counted).toMatchObject({ openmodeldb: 4, github: 3, local: 1 });
  });

  it('registers a model’s examples for the picture route: the card takes the first pair’s result, the page every example, a model with none has none', async () => {
    const { catalog, thumbs } = world();
    await catalog.snapshot(); // the lists are in the cache (a list answers from it)
    const rows = (await catalog.list(page({ kind: ['upscaler'] }))).items;
    const good = rows.find((row) => row.file === '4x_Good.pth');
    const former = rows.find((row) => row.file === '4x_Former.pth');
    expect(thumbs.urlOf(good?.thumb?.split('/').at(-1) ?? '')).toBe(PAIR_AFTER);
    expect(former?.thumb).toBeUndefined();

    const detail = await catalog.detail('upscaler:4x_Good.pth');
    expect(detail.pictures).toHaveLength(2);
    expect(detail.pictures[1]).toMatchObject({
      after: { original: PAIR_AFTER },
      before: { original: PAIR_BEFORE },
      caption: 'Test case',
    });
    expect(thumbs.urlOf(detail.pictures[1]?.before?.thumb.split('/').at(-1) ?? '')).toBe(
      PAIR_BEFORE,
    );
    expect((await catalog.detail('upscaler:4x_Former.pth')).pictures).toEqual([]);
  });

  it('never calls a file the studio’s own for its hash alone: the hash must be the seed’s or an origin’s', async () => {
    const { catalog, folders } = world();
    folders.files.push(local('4x_Good.pth', { bytes: 500, sha256: fakeSha('his') }));
    expect((await catalog.disks())[0]).toMatchObject({ owned: false, sha256: fakeSha('his') });
  });

  it('never calls a file in a read-only root the studio’s own', async () => {
    const { catalog, folders } = world();
    folders.files.push(local('4x_Remacri.pth', { bytes: 100, sha256: REMACRI, readOnly: true }));
    const [row] = (await catalog.list(page({ kind: ['upscaler'] }, true))).items;
    expect(row).toMatchObject({ removable: false, state: { byHand: true } });
    expect((await catalog.disks())[0]).toMatchObject({ owned: false });
  });

  it('never swaps a pick whose file is gone, and with no pick runs only the studio’s own model, and only when it is installed', async () => {
    const stale = world({ upscaler: 'gone.pth', degrid: 'auto' });
    stale.folders.files.push(local('4x_Remacri.pth', { bytes: 100, sha256: REMACRI }));
    expect(await stale.catalog.pickOf('upscaler')).toMatchObject({ chosen: true, row: undefined });

    const none = world({ degrid: 'auto' });
    expect(await none.catalog.pickOf('upscaler')).toMatchObject({ chosen: false, row: undefined });
    none.folders.files.push(local('4x_Good.pth', { bytes: 500 }));
    expect(await none.catalog.pickOf('upscaler')).toMatchObject({ chosen: false, row: undefined });
    none.folders.files.push(local('4x_Remacri.pth', { bytes: 100, sha256: REMACRI }));
    expect(await none.catalog.pickOf('upscaler')).toMatchObject({
      chosen: false,
      row: { file: '4x_Remacri.pth' },
    });

    const chosen = world({ upscaler: '4x_Good.pth', degrid: 'auto' });
    chosen.folders.files.push(local('4x_Good.pth', { bytes: 500 }));
    expect(await chosen.catalog.pickOf('upscaler')).toMatchObject({
      chosen: true,
      row: { file: '4x_Good.pth' },
    });
  });

  it('runs the crown with no pick even when an advised partner is installed too: an advice marks, it never takes the default', async () => {
    const { catalog } = world({ degrid: 'auto' });
    const [crown] = (await catalog.list(page({ kind: ['upscaler'] }))).items;
    if (crown === undefined) {
      throw new Error('the seed lists no upscaler');
    }
    const here = { state: 'present', name: 'x.pth' } as const;
    const partner = { ...crown, id: 'upscaler:x.pth', file: 'x.pth', crown: false, state: here };
    const own = { ...crown, state: here };
    expect(crown.advised).toBe(true);
    expect(pickFrom([partner, own], 'upscaler', { degrid: 'auto' }).row?.file).toBe(own.file);
  });

  it('answers a pick from the cache as it is: no source is asked, so a press never waits on the network', async () => {
    const { catalog, cache, folders } = world();
    folders.files.push(local('4x_Remacri.pth', { bytes: 100, sha256: REMACRI }));
    expect((await catalog.pickOf('upscaler')).row).toMatchObject({ crown: true });
    expect(await cache.list('openmodeldb')).toBeUndefined();
    await catalog.snapshot();
    expect(await cache.list('openmodeldb')).toBeDefined();
  });

  it('lists from the cache on request: the default is named with no source asked', async () => {
    const { catalog, cache } = world();
    const list = await catalog.list(
      HelperListInputSchema.parse({ filters: { kind: ['upscaler'] }, cached: true }),
    );
    expect(list.items[0]).toMatchObject({ crown: true });
    expect(await cache.list('openmodeldb')).toBeUndefined();
  });

  it('answers a list from the cache and refreshes behind it: the first answer has the seed only, the next one the lists the refresh brought', async () => {
    const { catalog, cache, nextRefresh } = world();
    const refreshed = nextRefresh();
    const first = await catalog.list(page({ kind: ['upscaler'] }));
    expect(first.items.map((row) => row.name)).toEqual(['Remacri']);
    await refreshed;
    expect(await cache.list('openmodeldb')).toBeDefined();
    const second = await catalog.list(page({ kind: ['upscaler'] }));
    expect(second.items.map((row) => row.name)).toContain('4x Good');
  });

  it('never waits on a stale source: the old list is answered as it is while its source is out, and a cached read starts no refresh', async () => {
    const { catalog, web, clock, started, nextRefresh } = world();
    const first = nextRefresh();
    await catalog.list(page({ kind: ['upscaler'] }));
    await first;
    expect(started.refreshes).toBe(1);
    web.down = true;
    clock.set('2026-01-01T03:00:00Z'); // every list is past its hour, and the source cannot be reached
    const old = await catalog.list(page({ kind: ['upscaler'] }));
    expect(old.items.map((row) => row.name)).toContain('4x Good'); // the last list stays
    expect(started.refreshes).toBe(2); // the refresh runs behind the answer
    clock.set('2026-01-01T06:00:00Z');
    await catalog.list(HelperListInputSchema.parse({ cached: true, limit: 50 }));
    expect(started.refreshes).toBe(2); // a cached read touches no source, stale or not
  });

  it('says a source is down after a first start with no network: the refresh that failed is told, and the next answer carries its state', async () => {
    const { catalog, web, nextRefresh } = world();
    web.down = true;
    const failed = nextRefresh();
    const first = await catalog.list(page({ kind: ['upscaler'] }));
    expect(first.items.map((row) => row.name)).toEqual(['Remacri']); // the seed answers at once
    await failed;
    const next = await catalog.list(page({ kind: ['upscaler'] }));
    expect(next.fetch.state).not.toBe('fresh');
  });
});

describe('the restorers beside the upscalers', () => {
  /** A catalog with a ×4 and a ×1 model of the list on disk, both in the one folder the engine reads. */
  const withBoth = async (picks: HelpersSettings) => {
    const here = world(picks);
    await here.catalog.snapshot();
    here.folders.files.push(
      local('4x_Good.pth', { bytes: 500 }),
      local('1x_Clean.pth', { bytes: 300 }),
    );
    return here;
  };
  const filesOf = async (here: Awaited<ReturnType<typeof withBoth>>, kind: HelperKind) =>
    (await here.catalog.list(page({ kind: [kind] }, true))).items.map((row) => row.file);

  it('lists a ×1 model as a restorer and a ×4 model as an upscaler, each once, from one folder', async () => {
    const here = await withBoth({ degrid: 'auto' });
    expect(await filesOf(here, 'restorer')).toEqual(['1x_Clean.pth']);
    expect(await filesOf(here, 'upscaler')).toEqual(['4x_Good.pth']);
    const everywhere = (await here.catalog.list(page({}))).items.filter(
      (row) => row.state.state === 'present',
    );
    expect(everywhere.map((row) => row.file).toSorted()).toEqual(['1x_Clean.pth', '4x_Good.pth']);
    expect((await here.catalog.disks()).flatMap((disk) => disk.ids).toSorted()).toEqual([
      'restorer:1x_Clean.pth',
      'upscaler:4x_Good.pth',
    ]);
  });

  it('offers no cleaner as an upscaler from a list cached before the split', async () => {
    const here = await withBoth({ degrid: 'auto' });
    const cached = here.cache.lists.get('openmodeldb');
    here.cache.lists.set('openmodeldb', {
      at: cached?.at ?? 0,
      data: (cached?.data ?? []).map((entry) =>
        entry.scale === 1 ? { ...entry, kind: 'upscaler' as const } : entry,
      ),
    });
    const upscalers = (await here.catalog.list(page({ kind: ['upscaler'] }))).items;
    expect(upscalers.map((row) => row.file)).not.toContain('1x_Clean.pth');
    expect(await filesOf(here, 'restorer')).toEqual(['1x_Clean.pth']);
  });

  it('runs the first installed restorer with none picked, and none when none is installed', async () => {
    const empty = world({ degrid: 'auto' });
    expect(await empty.catalog.pickOf('restorer')).toMatchObject({ chosen: false, row: undefined });
    const here = await withBoth({ degrid: 'auto' });
    expect(await here.catalog.pickOf('restorer')).toMatchObject({
      chosen: false,
      row: { file: '1x_Clean.pth' },
    });
  });

  it('reads a ×1 model an older pick named as the upscaler as the restorer’s pick, and leaves the upscaler its default', async () => {
    const here = await withBoth({ upscaler: '1x_Clean.pth', degrid: 'auto' });
    expect(await here.catalog.pickOf('restorer')).toMatchObject({
      chosen: true,
      row: { file: '1x_Clean.pth' },
    });
    expect(await here.catalog.pickOf('upscaler')).toMatchObject({ chosen: false, row: undefined });
  });
});

describe('the decoders’ fit to the installed models', () => {
  const sdxl = (id: string): FitModel => ({
    id,
    name: id.toUpperCase(),
    previewDecoder: { name: 'taesdxl_decoder', from: 'engine' },
  });
  const installed: FitModel[] = [
    sdxl('sdxl-base'),
    sdxl('sdxl-turbo'),
    { id: 'flux1-dev', name: 'FLUX', previewDecoder: { name: 'taef1_decoder', from: 'hint' } },
    { id: 'unknown-one', name: 'Unknown' }, // never loaded, no hint: fits no decoder
  ];

  it('says which installed models each decoder serves, or its family when none is installed', async () => {
    const { catalog } = world({ degrid: 'auto' }, installed);
    await catalog.snapshot();
    const rows = (await catalog.list(page({ kind: ['preview-decoder'] }))).items;
    const fits = (file: string) => rows.find((row) => row.file === file)?.fits?.map((m) => m.id);
    expect(fits('taesdxl_decoder.pth')).toEqual(['sdxl-base', 'sdxl-turbo']);
    expect(fits('taef1_decoder.pth')).toEqual(['flux1-dev']);
    expect(fits('taesd_decoder.pth')).toEqual([]);
    expect(rows.find((row) => row.file === 'taesd_decoder.pth')?.family).toBe('SD 1.5');
  });

  it('counts «Сумісні зі встановленими» and each installed model in the facet «Для моделі», and narrows the list to what fits the chosen one', async () => {
    const { catalog } = world({ degrid: 'auto' }, installed);
    await catalog.snapshot();
    const [facet] = await catalog.facets({
      filters: { kind: ['preview-decoder'] },
      installed: false,
      narrow: '',
      field: 'for',
      all: true,
    });
    expect(facet?.values).toEqual([
      { value: '*', count: 2 },
      { value: 'flux1-dev', count: 1 },
      { value: 'sdxl-base', count: 1 },
      { value: 'sdxl-turbo', count: 1 },
    ]);
    const narrowed = await catalog.list(page({ kind: ['preview-decoder'], for: ['flux1-dev'] }));
    expect(narrowed.items.map((row) => row.file)).toEqual(['taef1_decoder.pth']);
    const any = await catalog.list(page({ for: ['*'] }));
    expect(any.items.map((row) => row.file).toSorted()).toEqual([
      'taef1_decoder.pth',
      'taesdxl_decoder.pth',
    ]);
  });
});

/** The source of the first file a plan fetches. */
const sourceOf = (planned: HelperDownloadPlan) =>
  planned.kind === 'ready' ? planned.files[0]?.source : undefined;

describe('the download plan', () => {
  it('refuses a row with a reason, naming it', async () => {
    const { plan } = world();
    await expect(plan('upscaler:4x_Former.pth')).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'engine-unreadable' },
    });
  });

  it('answers a file that is here or queued with its row and queues nothing', async () => {
    const { plan, folders, queue } = world();
    folders.files.push(local('4x_Good.pth', { bytes: 500 }));
    expect((await plan('upscaler:4x_Good.pth')).kind).toBe('present');
    queue.set('upscaler:4x_Remacri.pth', { state: 'queued' });
    expect((await plan('upscaler:4x_Remacri.pth')).kind).toBe('active');
  });

  it('plans a listed file into the first writable root, checked by the size and hash the list promises, and names its origin', async () => {
    const { plan } = world();
    const planned = await plan('upscaler:4x_Good.pth');
    expect(planned).toMatchObject({ kind: 'ready', root: 'E:\\Models' });
    expect(sourceOf(planned)).toMatchObject({
      url: GOOD_URL,
      bytes: 500,
      sha256: fakeSha('good'),
      folder: 'upscale_models',
    });
    expect(planned.kind === 'ready' ? planned.files[0]?.origin : undefined).toMatchObject({
      kind: 'upscaler',
      folder: 'upscale_models',
      file: '4x_Good.pth',
      bytes: 500,
      source: 'openmodeldb',
    });
  });

  it('pins a GitHub tree file at its commit and a Hugging Face file at the repo’s, each checked by what the host gives (a git blob id where there is no sha256)', async () => {
    const { plan } = world();
    expect(sourceOf(await plan('preview-decoder:taesd_decoder.pth'))).toMatchObject({
      url: `https://github.com/madebyollin/taesd/raw/${TREE_COMMIT}/taesd_decoder.pth`,
      gitBlob: BLOB,
      folder: 'vae_approx',
    });
    expect(sourceOf(await plan('upscaler:hf/o/spandrel/x2.pth'))).toMatchObject({
      url: `https://huggingface.co/o/spandrel/resolve/${fakeCommit('spandrel')}/x2.pth`,
      sha256: fakeSha('x2'),
      folder: 'upscale_models/hf/o/spandrel',
    });
    const plain = sourceOf(await plan('upscaler:hf/o/spandrel/x3.pth'));
    expect(plain).toMatchObject({ gitBlob: 'd'.repeat(40) });
    expect(plain).not.toHaveProperty('sha256');
  });

  it('lists a gated repo’s file locked and refuses it while no token is stored, then plans it, pinned at the repo’s commit, once one is', async () => {
    const GATED = 'upscaler:hf/o/closed/x4.pth';
    const locked = world();
    await locked.catalog.snapshot();
    const row = async (w: typeof locked) =>
      (await w.catalog.snapshot({ cached: true })).rows.find((one) => one.id === GATED);
    expect((await row(locked))?.needsKey).toBe('huggingface');
    await expect(locked.plan(GATED)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'gated', source: 'huggingface' },
    });

    const stored = world(undefined, undefined, () => true);
    await stored.catalog.snapshot();
    expect((await row(stored))?.needsKey).toBeUndefined();
    expect(sourceOf(await stored.plan(GATED))).toMatchObject({
      url: `https://huggingface.co/o/closed/resolve/${fakeCommit('closed')}/x4.pth`,
      sha256: fakeSha('x4'),
    });
  });

  it('refuses a file name the folder or the address would read differently, and an unknown row', async () => {
    const { plan } = world();
    await expect(plan('upscaler:hf/o/spandrel/bad name.pth')).rejects.toMatchObject({
      details: { reason: 'path' },
    });
    await expect(plan('upscaler:nothing.pth')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
