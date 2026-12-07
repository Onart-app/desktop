import type { ProviderPrice } from '@onart/contracts';

/**
 * How a model takes the size of a picture: a width and a height between `min` and `max` on a grid of `step` (each model's own schema
 * says; the studio's frame sides follow it).
 */
export interface RunwareSize {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/**
 * One model of Runware, as data: its AIR id (the `model` of the task), the id the studio's model id is made of, its name as Runware
 * writes it, the sizes its schema takes, the most reference pictures it edits with, whether it takes a seed, and the price its page states.
 */
export interface RunwareRow {
  /** The model's AIR id (`runware:400@4`): the provider's own id of it, sent as the task's `model`. */
  readonly model: string;
  /** The id the studio's model id is made of: Runware's own id of the model's page (`bfl-flux-2-klein-4b`). */
  readonly slug: string;
  /** The model's name as Runware writes it. */
  readonly name: string;
  readonly size: RunwareSize;
  /** The most reference pictures the model edits with (`inputs.referenceImages`); absent: it draws from a text alone. */
  readonly edit?: number;
  /** Whether the model takes a seed. */
  readonly seed?: boolean;
  /** What Runware states for a call; absent where its page states none. */
  readonly price?: ProviderPrice;
}

const READ = '2026-12-05';

/**
 * The price a model's page states: what a picture cost when measured at square sizes (`[side, dollars]`, drawn at the model's default
 * steps, which a call keeps because it sends none). A frame is priced by the first measured size whose pixels hold it, and a frame past
 * the largest measured has no known price; the least amount is what a menu shows as «from».
 */
const measured = (slug: string, sizes: readonly (readonly [number, number])[]): ProviderPrice => ({
  amount: Math.min(...sizes.map(([, dollars]) => dollars)),
  unit: 'image',
  currency: 'USD',
  sizes: sizes.map(([side, amount]) => ({ pixels: side * side, amount })),
  read: READ,
  source: `https://runware.ai/docs/models/${slug}`,
});

/**
 * The rows of Runware's models: those whose page states a measured price, so each is priced before the run. A reference picture is billed
 * by Runware on top of the picture and its price is not stated, so a frame that sends one has no known price. Runware lists many more models
 * under one API; a row is the cost of one more.
 */
export const RUNWARE_ROWS: readonly RunwareRow[] = [
  {
    model: 'bfl:flux@3-image-klein',
    slug: 'bfl-flux-3-image-klein',
    name: 'FLUX 3 Image Klein',
    size: { min: 128, max: 4096, step: 16 },
    edit: 4,
    seed: true,
    price: measured('bfl-flux-3-image-klein', [
      [512, 0.0012],
      [1024, 0.0024],
      [2048, 0.0132],
      [4096, 0.0971],
    ]),
  },
  {
    model: 'runware:400@4',
    slug: 'bfl-flux-2-klein-4b',
    name: 'FLUX.2 [klein] 4B',
    size: { min: 128, max: 2048, step: 16 },
    edit: 4,
    seed: true,
    price: measured('bfl-flux-2-klein-4b', [
      [1024, 0.0011],
      [2048, 0.0033],
    ]),
  },
  {
    model: 'runware:400@2',
    slug: 'bfl-flux-2-klein-9b',
    name: 'FLUX.2 [klein] 9B',
    size: { min: 128, max: 2048, step: 16 },
    edit: 4,
    seed: true,
    price: measured('bfl-flux-2-klein-9b', [
      [1024, 0.00143],
      [2048, 0.00715],
    ]),
  },
  {
    model: 'runware:400@1',
    slug: 'bfl-flux-2-dev',
    name: 'FLUX.2 [dev]',
    size: { min: 512, max: 2048, step: 16 },
    edit: 4,
    seed: true,
    price: measured('bfl-flux-2-dev', [
      [512, 0.004],
      [1024, 0.0131],
      [2048, 0.0543],
    ]),
  },
  {
    model: 'krea:krea@2-turbo',
    slug: 'krea-2-turbo',
    name: 'Krea 2 Turbo',
    size: { min: 64, max: 2048, step: 16 },
    edit: 4,
    seed: true,
    price: measured('krea-2-turbo', [
      [512, 0.0015],
      [1024, 0.0045],
      [2048, 0.0179],
    ]),
  },
  {
    model: 'runware:z-image@turbo',
    slug: 'alibaba-z-image-turbo',
    name: 'Z-Image-Turbo',
    size: { min: 128, max: 2048, step: 16 },
    seed: true,
    price: measured('alibaba-z-image-turbo', [
      [512, 0.0012],
      [1024, 0.0023],
      [2048, 0.0116],
    ]),
  },
  {
    model: 'runware:100@1',
    slug: 'bfl-flux-1-schnell',
    name: 'FLUX.1 [schnell]',
    size: { min: 128, max: 2048, step: 64 },
    seed: true,
    price: measured('bfl-flux-1-schnell', [
      [512, 0.001],
      [1024, 0.002],
      [2048, 0.0059],
    ]),
  },
  {
    model: 'runware:101@1',
    slug: 'bfl-flux-1-dev',
    name: 'FLUX.1 [dev]',
    size: { min: 128, max: 2048, step: 64 },
    seed: true,
    price: measured('bfl-flux-1-dev', [
      [512, 0.00364],
      [1024, 0.00728],
      [2048, 0.02418],
    ]),
  },
];
