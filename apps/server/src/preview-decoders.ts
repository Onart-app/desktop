import { join } from 'node:path';

import { makeDecoderFacts, previewDecoderOf } from '@onart/core';
import { makeDecoderFactFile } from '@onart/infra';

import type { JobId, PreviewDecoderInfo } from '@onart/contracts';
import type { AdapterRegistry, DecoderFacts, EngineLatent } from '@onart/core';
import type { StudioConfig } from './config.ts';
import type { Stores } from './stores.ts';
import type { Logger } from 'pino';

/** The decoder the model `model` needs, as far as it is known: the engine's report for one of its weight files, else its manifest's hint. */
export const decoderOfModel =
  (adapters: Pick<AdapterRegistry, 'get'>, facts: Pick<DecoderFacts, 'of'>) =>
  (model: string | undefined): PreviewDecoderInfo | undefined => {
    const manifest = model === undefined ? undefined : adapters.get(model)?.manifest;
    return manifest === undefined ? undefined : previewDecoderOf(manifest, facts);
  };

/** What the studio knows of the preview decoders the models need, and the two ways it learns and uses it. */
export interface PreviewDecoders {
  /** What the engine reported of held models' latent formats, per weight file (bounded, kept in `<data>/cache/decoder-facts.json`). */
  readonly facts: DecoderFacts;
  /** Remembers what the engine reported for a weight file (the memory bridge calls it at every reading). */
  readonly learn: (file: string, latent: EngineLatent) => void;
  /** The decoder the model of a job needs, as far as it is known (the engine driver asks it for every generation). */
  readonly ofJob: (job: JobId) => PreviewDecoderInfo | undefined;
}

/** Loads the facts the engine reported in earlier runs; a save that fails is logged and kept in memory. */
export async function buildPreviewDecoders(inputs: {
  config: Pick<StudioConfig, 'dataDir'>;
  log: Logger;
  stores: { jobs: Pick<Stores['jobs'], 'findRecord'> };
  adapters: Pick<AdapterRegistry, 'get'>;
}): Promise<PreviewDecoders> {
  const { config, log, stores, adapters } = inputs;
  const facts = await makeDecoderFacts({
    store: makeDecoderFactFile(join(config.dataDir, 'cache', 'decoder-facts.json')),
    onSaveError: (error) => {
      log.child({ module: 'engine' }).warn({ err: error }, 'cannot save the latent formats');
    },
  });
  const ofModel = decoderOfModel(adapters, facts);
  return {
    facts,
    learn: (file, latent) => {
      facts.note(file, latent);
    },
    ofJob: (job) => ofModel(stores.jobs.findRecord(job)?.resolved.model),
  };
}
