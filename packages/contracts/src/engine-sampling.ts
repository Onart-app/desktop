import { comboChoices } from './held-loaders.ts';

import type { ObjectInfoFixture } from './adapter-object-info.ts';
import type { Manifest } from './manifest.ts';

/** The sampler and scheduler names an engine accepts, in its own order. */
export interface EngineSampling {
  readonly sampler: readonly string[];
  readonly scheduler: readonly string[];
}

/** The node and the two inputs of the engine's list that name the samplers and the schedulers. */
const SAMPLING_NODE = 'KSampler';

/** The names one combo input of `KSampler` offers; empty when the node list has no such input. */
const namesOf = (fixture: Pick<ObjectInfoFixture, 'specs'>, input: string): string[] => {
  const spec = fixture.specs[SAMPLING_NODE]?.input.required?.[input];
  return (spec === undefined ? [] : (comboChoices(spec) ?? [])).filter(
    (name): name is string => typeof name === 'string' && name !== '',
  );
};

/**
 * The sampler and scheduler names the engine's node list offers (`KSampler`'s `sampler_name` and `scheduler` combos), so a newer
 * engine brings its own names; `undefined` when the list has neither.
 */
export function engineSamplingOf(
  fixture: Pick<ObjectInfoFixture, 'specs'>,
): EngineSampling | undefined {
  const sampler = namesOf(fixture, 'sampler_name');
  const scheduler = namesOf(fixture, 'scheduler');
  return sampler.length === 0 && scheduler.length === 0 ? undefined : { sampler, scheduler };
}

/** `suited` first, then every name of `all` it does not hold. */
const followed = (suited: readonly string[], all: readonly string[]): string[] => [
  ...suited,
  ...all.filter((name) => !suited.includes(name)),
];

/** The one control of a manifest: its list, the default first, then the engine's other names; nothing when the manifest has no control. */
function widened(
  own: readonly string[] | undefined,
  fallback: string | undefined,
  engine: readonly string[],
): { suited: string[]; offered: string[] } | undefined {
  if (own === undefined) {
    return undefined;
  }
  const suited = fallback === undefined ? [...own] : followed([fallback], own);
  return { suited, offered: followed(suited, engine) };
}

/**
 * The manifest with every sampler and scheduler the engine offers: `advanced.sampler` / `scheduler` become the whole list (what suits
 * the model first, its default at the head, then the engine's other names in the engine's order, so a request naming any of them
 * passes `validateRequest` and `onart` and MCP take the same names) and `advanced.suited` keeps what the manifest said suits it. A
 * control the manifest does not have stays absent; a manifest already widened is returned as it is. Pure.
 */
export function withEngineSampling(manifest: Manifest, engine: EngineSampling): Manifest {
  const advanced = manifest.advanced;
  if (advanced?.suited !== undefined) {
    return manifest;
  }
  const sampler = widened(advanced?.sampler, manifest.defaults.sampler, engine.sampler);
  const scheduler = widened(advanced?.scheduler, manifest.defaults.scheduler, engine.scheduler);
  if (advanced === undefined || (sampler === undefined && scheduler === undefined)) {
    return manifest;
  }
  return {
    ...manifest,
    advanced: {
      ...advanced,
      ...(sampler === undefined ? {} : { sampler: sampler.offered }),
      ...(scheduler === undefined ? {} : { scheduler: scheduler.offered }),
      suited: {
        ...(sampler === undefined ? {} : { sampler: sampler.suited }),
        ...(scheduler === undefined ? {} : { scheduler: scheduler.suited }),
      },
    },
  };
}
