/**
 * The review data of one entry: what no source gives. For a template the studio built at run time it is derived
 * (`reviewOf`), with the overlay laid over it.
 */

import type { Manifest, ManifestMode } from '@onart/contracts';
import type { PlannedVariant } from './planned.ts';

/** The licence, with the text it was read from named in `note`. */
export interface ReviewLicense {
  readonly name: string;
  readonly commercial: 'yes' | 'no' | 'restricted' | 'outputs' | 'unknown';
  readonly note?: string;
  readonly url?: string;
}

/** The review data of one entry. */
export interface Review {
  /** The model id (manifest `id`); the entry's folder is named after it. */
  readonly id: string;
  readonly label: string;
  /** The short name in file names (manifest `short`). */
  readonly short: string;
  /** The template the graph, files and defaults come from. */
  readonly template: string;
  /** Other templates of the same model: the loader files they name that the primary does not become variants. */
  readonly extraTemplates?: readonly string[];
  readonly maker: string;
  readonly params?: string;
  /** The Hugging Face repo of «Відкрити на Hugging Face». */
  readonly card: string;
  readonly rank: number;
  /** The model the first run offers first where it can run (`catalog.starter`); on one entry at most. */
  readonly starter?: true;
  readonly date?: string;
  /** Overrides the template's own description. */
  readonly description?: string;
  readonly license: ReviewLicense;
  readonly defaultsSource: 'template' | 'card';
  /** The engine's name for the preview decoder the model's latents need (`catalog.previewDecoder`): a hint read from the engine's source by hand, before any load has told it. */
  readonly previewDecoder?: string;
  readonly limits: {
    readonly minSide: number;
    readonly maxSide: number;
    readonly multipleOf: number;
    /** The most pixels a frame holds, where the makers state one (`maxPixelsSource` names the page). */
    readonly maxPixels?: number;
  };
  /** The page where the model's makers state `limits.maxPixels`; required with it. */
  readonly maxPixelsSource?: string;
  readonly advanced: {
    readonly steps: readonly [number, number];
    readonly cfg: readonly [number, number, number];
    readonly sampler?: readonly string[];
    readonly scheduler?: readonly string[];
  };
  /**
   * A model distilled to one step count: the count its makers give and the page that says so (`catalog.distilled`). The steps range is
   * that count alone and the default and every built-in profile run it, whatever the template or `advanced.steps` say.
   */
  readonly distilled?: { readonly steps: number; readonly source: string };
  readonly aspects?: readonly string[];
  /** The allowance for activations in MiB (default 1536). */
  readonly activationMb?: number;
  /** A default negative prompt, when the model's card gives one (the template's own sample is never used). */
  readonly negative?: string;
  /**
   * The words that ask this model for a transparent background (manifest `dialect.transparent`); absent: the neutral phrase. They
   * improve the prompt only: whether the model offers the feature is its VAE's to say.
   */
  readonly transparent?: { readonly prefix?: string; readonly suffix?: string };
  /** Sibling files never offered as variants although their name carries a quant suffix (an all-in-one checkpoint beside the unet). */
  readonly skipSiblings?: readonly string[];
  /**
   * Variant id and label of a file by its name, for a file the quant suffix does not name. `cpu` is a hand-read fact about a text
   * encoder file (it loads on the processor): no source gives it.
   */
  readonly variants?: Readonly<
    Record<string, { readonly id: string; readonly label: string; readonly cpu?: true }>
  >;
  // What no source gives, read by hand from a model's card or a run. Each only improves an entry: it lays a reviewed
  // value over the derived one and never decides what the model is offered.
  /** What a mode takes beyond what its graph says (the references the card names), by mode name; it adds no mode and removes none. */
  readonly modes?: Readonly<Record<string, Partial<ManifestMode>>>;
  /** The features the model's card states (`negative: 'cfg>1'`, `transparent`), laid over what the graph and its VAE say. */
  readonly features?: Partial<Manifest['features']>;
  /** The cfg the model asks for when a negative prompt is given (`defaults.cfgWithNegative`). */
  readonly cfgWithNegative?: number;
  /** The profiles the card names, in place of the ones made from the template's native size. */
  readonly profiles?: Manifest['profiles'];
  /** What «Деталізувати» does for the model (`refine`). */
  readonly refine?: Manifest['refine'];
  /** The model's own prompting and transparency words, laid over the derived dialect. */
  readonly dialect?: Manifest['dialect'];
  /** The model's own LoRA block (its key map), in place of the generic one. */
  readonly loras?: Manifest['loras'];
  /** Files no template names (a community quant), by role: each joins that role's variants. */
  readonly extraVariants?: Readonly<Record<string, readonly PlannedVariant[]>>;
}

/** What no source gives, by template name: it only improves an entry, and a template absent from it is built all the same. */
export type CatalogOverlay = Readonly<Record<string, Omit<Review, 'template'>>>;
