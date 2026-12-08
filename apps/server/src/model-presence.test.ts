import { TEMPLATE_ADAPTERS } from '@onart/comfy-template';
import { fitDefaultVariants } from '@onart/core';
import { makeFixedClock, makeMemoryEventBus, settle } from '@onart/core/testing';
import { describe, expect, it } from 'vitest';

import { chosenVariantsOf } from './chosen-variants.ts';
import {
  cachedPresence,
  holdsWhole,
  keepWholeVariantsFresh,
  makeWholeVariants,
} from './model-presence.ts';
import { openStopRig } from './testing/stop-rig.ts';

import type { FilePresence, ModelRoot } from '@onart/core';

const zImage = TEMPLATE_ADAPTERS.find(
  (adapter) => adapter.manifest.id === 'z-image-turbo',
)?.manifest;
const entry = zImage?.sources?.diffusion;
if (zImage === undefined || entry === undefined) {
  throw new Error('Z-Image Turbo is not among the template adapters');
}
const MODEL = zImage.id;
const GPU_MB = 12_288;
const FITTED = fitDefaultVariants(zImage, GPU_MB).diffusion;
const OTHER = entry.variants.find((one) => one.id !== FITTED);
if (FITTED === undefined || OTHER === undefined) {
  throw new Error('Z-Image Turbo has no second diffusion variant to keep');
}

/** The pick Z-Image Turbo gets, through the one function the studio reads, from the cache `whole`. */
const pick = (whole: (model: string, role: string, variant: string) => boolean) =>
  chosenVariantsOf(zImage, undefined, { gpuTotalMb: GPU_MB, computeCap: null }, whole).diffusion;

/** A presence that says the given variants of Z-Image Turbo's diffusion role are whole, counting how often it is asked. */
const presenceOf = (here: Set<string>) => {
  const asked = { count: 0 };
  const presence = (): Promise<FilePresence[]> => {
    asked.count += 1;
    return Promise.resolve(
      [...here].map((variant) => ({ role: 'diffusion', variant, present: true, queued: false })),
    );
  };
  return { asked, presence };
};

const roots: ModelRoot[] = [
  { path: 'A', readOnly: false },
  { path: 'B', readOnly: false },
];

describe('holdsWhole (the one rule of «is the file here»)', () => {
  const FILE = { folder: 'f', name: 'n', bytes: 8 };
  const locate = (held: Record<string, number>) => (root: string) =>
    Promise.resolve(
      held[root] === undefined
        ? undefined
        : { folder: FILE.folder, path: root, sizeBytes: held[root], mtimeMs: 0 },
    );

  it('lets the first root that holds the name decide, and counts only the right size', async () => {
    expect(await holdsWhole(locate({ A: 8, B: 8 }), roots, FILE)).toBe(true);
    expect(await holdsWhole(locate({ B: 8 }), roots, FILE)).toBe(true);
    // the damaged copy in A hides the whole one in B, as the engine would load A's
    expect(await holdsWhole(locate({ A: 3, B: 8 }), roots, FILE)).toBe(false);
    expect(await holdsWhole(locate({}), roots, FILE)).toBe(false);
  });
});

describe('makeWholeVariants (the cache the variant pick reads)', () => {
  it('is empty until the first read, and then a pick reads it with no ask of the disk', async () => {
    const world = presenceOf(new Set([OTHER.id]));
    const cache = makeWholeVariants({ presence: world.presence, manifests: () => [zImage] });

    expect(pick(cache.whole)).toBe(FITTED);
    expect(world.asked.count).toBe(0);

    await cache.refresh();
    const asked = world.asked.count;

    // the installed variant is kept in place of the fitted one that is not here
    expect(pick(cache.whole)).toBe(OTHER.id);
    expect(pick(cache.whole)).toBe(OTHER.id);
    expect(world.asked.count).toBe(asked);
  });

  it('gives the presence a decoder row’s fits judge by from the cache, with no ask of the disk per page', async () => {
    const world = presenceOf(new Set([OTHER.id]));
    const cache = makeWholeVariants({ presence: world.presence, manifests: () => [zImage] });
    await cache.refresh();
    const asked = world.asked.count;

    const file = cachedPresence(cache.whole)(zImage).find((one) => one.present);
    expect(file).toEqual({ role: 'diffusion', variant: OTHER.id, present: true, queued: false });
    // every variant of every role is told, the ones not here as absent
    expect(cachedPresence(cache.whole)(zImage).length).toBeGreaterThan(1);
    expect(world.asked.count).toBe(asked);
  });

  it('answers at once while a root is slow, and swaps the new answer in only when the read is done', async () => {
    const here = new Set([OTHER.id]);
    let release: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    let block = false;
    const cache = makeWholeVariants({
      presence: async () => {
        if (block) {
          await slow;
        }
        return [...here].map((variant) => ({
          role: 'diffusion',
          variant,
          present: true,
          queued: false,
        }));
      },
      manifests: () => [zImage],
    });
    await cache.refresh();
    expect(pick(cache.whole)).toBe(OTHER.id);

    // the file is deleted, and the read of the drive hangs
    here.clear();
    block = true;
    const reading = cache.refresh();
    await settle();

    expect(pick(cache.whole)).toBe(OTHER.id);
    release();
    await reading;
    expect(pick(cache.whole)).toBe(FITTED);
  });

  it('runs once more for a refresh asked during a read, and tells which models changed', async () => {
    const here = new Set<string>();
    const world = presenceOf(here);
    const told: (readonly string[])[] = [];
    const cache = makeWholeVariants({
      presence: world.presence,
      manifests: () => [zImage],
      changed: (models) => told.push(models),
    });

    const first = cache.refresh();
    here.add(OTHER.id);
    const second = cache.refresh();
    await Promise.all([first, second]);

    expect(world.asked.count).toBe(2);
    expect(told).toEqual([[MODEL]]);

    await cache.refresh();
    expect(told).toEqual([[MODEL]]);
  });

  it('keeps the answer it had when a read fails, and says why', async () => {
    const world = presenceOf(new Set([OTHER.id]));
    const errors: unknown[] = [];
    let fail = false;
    const cache = makeWholeVariants({
      presence: () => (fail ? Promise.reject(new Error('drive')) : world.presence()),
      manifests: () => [zImage],
      onError: (error) => errors.push(error),
    });
    await cache.refresh();

    fail = true;
    await cache.refresh();

    expect(errors).toHaveLength(1);
    expect(pick(cache.whole)).toBe(OTHER.id);
  });

  it('a studio that stops while a read is under way closes its database and publishes nothing after it', async () => {
    const rig = await openStopRig();
    try {
      let release = (): void => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let started = (): void => undefined;
      const reading = new Promise<void>((resolve) => {
        started = resolve;
      });
      const world = presenceOf(new Set([OTHER.id]));
      const cache = makeWholeVariants({
        presence: async () => {
          started();
          await held;
          return world.presence();
        },
        manifests: () => [zImage],
        changed: (models) => {
          rig.bus.publish({ type: 'models.files', data: { models: [...models] } });
        },
        signal: rig.stopping,
      });

      const refreshing = cache.refresh(); // the read starts and is held in its look at the files
      await reading;
      rig.stop();
      release();
      await refreshing;

      expect(await rig.settled()).toEqual([]);
      expect(rig.publishedAfterStop()).toBe(0);
    } finally {
      await rig.dispose();
    }
  });

  it('reads, tells and logs nothing once the studio is stopping, even for a read under way', async () => {
    const stopping = new AbortController();
    const world = presenceOf(new Set([OTHER.id]));
    const told: (readonly string[])[] = [];
    const errors: unknown[] = [];
    const gate = { open: (): void => undefined };
    const cache = makeWholeVariants({
      presence: async () => {
        await new Promise<void>((resolve) => {
          gate.open = resolve;
        });
        return world.presence();
      },
      manifests: () => [zImage],
      changed: (models) => told.push(models),
      onError: (error) => errors.push(error),
      signal: stopping.signal,
    });

    const reading = cache.refresh();
    stopping.abort();
    gate.open();
    await reading;
    await cache.refresh();

    expect(told).toEqual([]);
    expect(errors).toEqual([]);
    expect(pick(cache.whole)).toBe(FITTED);
  });
});

describe('keepWholeVariantsFresh (what renews the cache)', () => {
  const download = (state: 'downloading' | 'downloaded') => ({
    type: 'models.download' as const,
    data: {
      target: MODEL,
      role: 'diffusion',
      name: 'f.safetensors',
      state,
      received: 1,
      total: 1,
      percent: 100,
      run: { received: 1, total: 1, percent: 100 },
    },
  });

  it('renews after a download ends and after a delete or a restore, not on progress', () => {
    const bus = makeMemoryEventBus(makeFixedClock('2026-11-06T08:00:00.000Z'));
    const refreshed = { count: 0 };
    keepWholeVariantsFresh({
      bus,
      cache: {
        refresh: () => {
          refreshed.count += 1;
          return Promise.resolve();
        },
      },
      rootsKey: () => 'roots',
    });

    bus.publish(download('downloading'));
    expect(refreshed.count).toBe(0);
    bus.publish(download('downloaded'));
    expect(refreshed.count).toBe(1);
    bus.publish({ type: 'models.files', data: { models: [MODEL] } });
    expect(refreshed.count).toBe(2);
  });
});
