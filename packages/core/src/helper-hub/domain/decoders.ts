import { catalogRoleKind, servesName, variantFileName } from '@onart/contracts';

import type { EngineLatent } from '../../engines/index.ts';
import type { HelperRow, Manifest, ModelId, PreviewDecoderInfo } from '@onart/contracts';

// Which preview decoder a model needs and which models a decoder file serves. The engine is the authority: it names the
// decoder (`latent_format.taesd_decoder_name`) of a model it holds, and a file serves a name by the engine's own rule. Nothing here decides
// which decoder a family needs; the words below only label a file for the user.

/** The family of each engine decoder name, in words: a label for a decoder file («Для: SDXL»), never a rule for which one a model takes. */
const FAMILY_WORDS: Readonly<Record<string, string>> = {
  taesd_decoder: 'SD 1.5',
  taesdxl_decoder: 'SDXL',
  taesd3_decoder: 'SD3',
  taef1_decoder: 'FLUX',
  taef2_decoder: 'FLUX.2',
  taeqi2_1_decoder: 'Qwen-Image 2.1',
  lighttaew2_1: 'Qwen-Image 2512, Anima',
};

/** The family of a decoder file in words: the one of the first engine name the file serves; `undefined` for a file none of them names. */
const familyOf = (file: string): string | undefined =>
  Object.entries(FAMILY_WORDS).find(([name]) => servesName(file, name))?.[1];

/** The key a model's weight file is remembered by: its last path segment, lower case (the manifest and the engine may spell the folder differently). */
export const factKeyOf = (file: string): string =>
  (file.replaceAll('\\', '/').split('/').at(-1) ?? file).toLowerCase();

/**
 * The file names of a model's latent-making weights: every variant of its diffusion and checkpoint roles. The latent format belongs to
 * the architecture, so a fact learned from one variant answers for all of them.
 */
const weightFilesOf = (manifest: Manifest): string[] =>
  Object.entries(manifest.sources ?? {}).flatMap(([role, source]) => {
    const kind = catalogRoleKind(manifest.catalog ?? {}, role);
    return kind === 'diffusion' || kind === 'checkpoint'
      ? source.variants.map((variant) => variantFileName(variant))
      : [];
  });

/** What the studio has learned of held models, by weight file (see `makeDecoderFacts`). */
export interface DecoderFactsRead {
  /** The latent facts the engine reported for `file`, or `undefined` when no load of it has been seen. */
  of(file: string): EngineLatent | undefined;
}

/**
 * Which decoder a model needs, by what is known: the engine's report for one of its weight files (`from: 'engine'`), else the manifest's
 * hint (`from: 'hint'`, before any load), else `undefined`. The hint improves the answer and never gates; a model with neither is unknown.
 */
export const previewDecoderOf = (
  manifest: Manifest,
  facts: DecoderFactsRead,
): PreviewDecoderInfo | undefined => {
  for (const file of weightFilesOf(manifest)) {
    const fact = facts.of(file);
    if (fact !== undefined) {
      return { name: fact.decoder, rgb: fact.rgb, from: 'engine' };
    }
  }
  const hint = manifest.catalog?.previewDecoder;
  return hint === undefined ? undefined : { name: hint, from: 'hint' };
};

/** An installed image model as the decoders' fit sees it. */
export interface FitModel {
  readonly id: ModelId;
  readonly name: string;
  readonly previewDecoder?: PreviewDecoderInfo | undefined;
}

/**
 * The preview-decoder rows with the models they fit and their family in words (the other rows are as they are): a model fits a file when
 * the engine's name for the model's decoder is one the file serves; a model whose answer is unknown, or that has no decoder, fits none.
 */
export const withFits = (rows: readonly HelperRow[], models: readonly FitModel[]): HelperRow[] =>
  rows.map((row) => {
    if (row.kind !== 'preview-decoder') {
      return row;
    }
    const family = familyOf(row.file);
    const fits = models
      .filter(({ previewDecoder }) => {
        const name = previewDecoder?.name;
        return name !== undefined && name !== null && servesName(row.file, name);
      })
      .map(({ id, name }) => ({ id, name }));
    return { ...row, fits, ...(family === undefined ? {} : { family }) };
  });
