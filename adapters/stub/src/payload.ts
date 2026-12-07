import { drawnSize, inputName } from '@onart/contracts';

import type { Manifest, ResolvedJob } from '@onart/contracts';

/**
 * How the stub engine paints a job (infra `stub/stub-payload.ts` is the reading side):
 * `gradient` from the seed alone, `mosaic` one tile column per ref, `guided` one per named picture, `tint` the gradient
 * pulled toward the init image's colour by `strength`, `patch` the init's colour with a patch laid over its middle (the mask's stand-in).
 */
type StubPattern = 'gradient' | 'mosaic' | 'tint' | 'patch' | 'guided';

/** The stub engine's job payload, format `stub/1`: everything that changes the picture. */
export interface StubPayload {
  readonly [key: string]: unknown;
  readonly format: 'stub/1';
  /** The model the engine "loads": the manifest id, for `health().model`. */
  readonly model: string;
  readonly pattern: StubPattern;
  readonly prompt: string;
  readonly negative: string;
  readonly seed: number;
  readonly width: number;
  readonly height: number;
  readonly steps: number;
  readonly cfg: number;
  /** The model's own knobs that departed from their defaults (`grain`, `mirror`, `palette`); absent when none did. */
  readonly params?: Readonly<Record<string, number | boolean | string>>;
  /** Staged input names (`<sha256>.<ext>`), in ref order. */
  readonly refs: readonly string[];
  /** Staged names of each named input's pictures, by input name; absent when the job named none. */
  readonly images?: Readonly<Record<string, readonly string[]>>;
  readonly init?: { readonly image: string; readonly strength: number };
  /** Staged name of the mask (`patch`): the stub never reads its pixels, it only has to be staged. */
  readonly mask?: string;
  readonly loras: readonly { readonly name: string; readonly strength: number }[];
  /** Where the PNG lands under the engine's `output\` folder, without the extension. */
  readonly output: string;
}

/** Each manifest mode → the pattern that renders it; a mode missing here is a bug. */
const PATTERNS: Readonly<Record<string, StubPattern>> = {
  pattern: 'gradient',
  remix: 'mosaic',
  tint: 'tint',
  patch: 'patch',
  guided: 'guided',
  restyle: 'guided',
};

/** Throws when a pattern lacks the image it paints from: `tint` and `patch` an init, `patch` a mask too. */
function requireImages(pattern: StubPattern, job: ResolvedJob): void {
  if ((pattern === 'tint' || pattern === 'patch') && job.init === undefined) {
    throw new Error(`stub ${pattern} needs an init image`);
  }
  if (pattern === 'patch' && job.mask === undefined) {
    throw new Error('stub patch needs a mask');
  }
}

/**
 * The size the stub paints: the job's draw box (`drawnSize`), cut to the frame on save. It paints any size, so a base scaled into
 * its box (`scaled`) is painted at the frame's own size, which the box's adapter gives back.
 */
const paintedSize = (job: ResolvedJob): { width: number; height: number } =>
  job.draw?.scaled === true ? { width: job.width, height: job.height } : drawnSize(job);

/** The staged names of the job's named pictures, by input; nothing for a job that named none. */
const stagedImages = (job: ResolvedJob): Pick<StubPayload, 'images'> =>
  job.images === undefined
    ? {}
    : {
        images: Object.fromEntries(
          Object.entries(job.images).map(([name, list]) => [name, list.map(inputName)]),
        ),
      };

/** Builds the `stub/1` payload of one resolved seed; pure, throws on an unknown mode. */
export function buildPayload(job: ResolvedJob, manifest: Manifest): StubPayload {
  const pattern = PATTERNS[job.mode];
  if (pattern === undefined || !(job.mode in manifest.modes)) {
    throw new Error(`the stub adapter has no mode ${job.mode}`);
  }
  requireImages(pattern, job);
  const strength = job.strength ?? manifest.modes[job.mode]?.strength ?? 1;
  return {
    format: 'stub/1',
    model: manifest.id,
    pattern,
    prompt: job.promptResolved,
    negative: job.negative,
    seed: job.seed,
    ...paintedSize(job),
    steps: job.steps,
    cfg: job.cfg,
    ...(job.params === undefined ? {} : { params: job.params }),
    refs: job.refs.map(inputName),
    ...stagedImages(job),
    ...(job.init !== undefined && (pattern === 'tint' || pattern === 'patch')
      ? { init: { image: inputName(job.init), strength } }
      : {}),
    ...(pattern === 'patch' && job.mask !== undefined ? { mask: inputName(job.mask) } : {}),
    loras: job.loras.map((lora) => ({ name: lora.name, strength: lora.strength })),
    output: `onart/${job.jobId}`,
  };
}
