import { isUrlVariant, roleVariant, variantFileName, variantSource } from '@onart/contracts';

import type { Manifest, ModelSource } from '@onart/contracts';

/** What a file is among the variants of its role; the manifest's facts plus the user's choice. */
export interface ModelFileVariantSpec {
  readonly id: string;
  readonly label: string;
  readonly origin: 'official' | 'community' | 'local';
  /** The file is known to load on the processor (text encoder only). */
  readonly cpu: boolean;
  /** The manifest's default variant of the role. */
  readonly default: boolean;
  /** The variant a job would load now: the setting, else the default. */
  readonly chosen: boolean;
}

/**
 * One source file of a model: the role that names it, what to find and how to verify it. A model lists every
 * role × variant, so one role appears once per quant.
 */
export interface ModelFileSpec {
  /** The manifest's role (`diffusion`, `vae`, …); for post-processing, the procedure kind. */
  readonly role: string;
  /** Which variant of the role this file is; absent for post-processing. */
  readonly variant?: ModelFileVariantSpec;
  /** The file name on disk. */
  readonly name: string;
  /** The folder relative to a model root, `/` between segments. */
  readonly folder: string;
  readonly bytes: number;
  /** Absent for a file nothing pins (a hand-placed helper model): it counts when a file of this name and size lies in a root. */
  readonly sha256?: string | undefined;
}

/** A model or a post-processing model and the files it needs. */
export interface ModelTarget {
  /** The model id, or the post-processing procedure kind. */
  readonly id: string;
  readonly kind: 'model' | 'postprocess';
  readonly files: readonly ModelFileSpec[];
}

/**
 * A studio-level post-processing model, as infra lists it (`POSTPROCESS_MODELS`) or as the pick of its helper kind answers: a pinned
 * `source`, or, for a file placed by hand that nothing pins, its `local` place and size (no download, no hash).
 */
export interface PostProcessModelSource {
  readonly kind: string;
  readonly file: string;
  readonly source?: ModelSource | undefined;
  readonly local?: { readonly folder: string; readonly bytes: number } | undefined;
  /** The files a model of several files needs beside its primary one: each by its role, with its folder, its pinned size and sha256. */
  readonly companions?:
    | readonly {
        readonly role: string;
        readonly file: string;
        readonly folder: string;
        readonly bytes: number;
        readonly sha256: string;
      }[]
    | undefined;
}

/** The user's choice (`models.variants`): model id → role → variant id. A stale entry counts as absent. */
export type ChosenVariants = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** One spec per variant of one role of a manifest; `chosen` marks the variant a job would load. */
const roleFiles = (
  manifest: Manifest,
  role: string,
  picked: string | undefined,
): ModelFileSpec[] => {
  const sources = manifest.sources?.[role];
  if (sources === undefined) {
    return [];
  }
  const chosen = roleVariant(manifest, role, picked).id;
  return sources.variants.map((variant) => ({
    role,
    variant: {
      id: variant.id,
      label: variant.label,
      origin: variant.origin,
      cpu: variant.cpu === true,
      default: variant.id === sources.default,
      chosen: variant.id === chosen,
    },
    name: variantFileName(variant),
    // a file of his own has no URL and no hash to check here (the catalog counts its hash in the background, never in a view): it is
    // present when a file of its name and size lies in a root
    ...(isUrlVariant(variant)
      ? variantSource(sources, variant)
      : { folder: sources.folder, bytes: variant.bytes }),
  }));
};

/**
 * The targets to check: for each manifest, one file per role × variant of its `sources` (in the
 * manifest's order; a manifest with none is skipped), with the variant the user chose flagged `chosen` (`chosen` =
 * `models.variants`; an absent or stale entry is the role's default); then one target per post-processing model,
 * whose file has no variant.
 */
export const modelTargets = (
  manifests: readonly Manifest[],
  postprocess: readonly PostProcessModelSource[],
  chosen: ChosenVariants = {},
): ModelTarget[] => [
  ...manifests.flatMap((manifest) => {
    const files = Object.keys(manifest.sources ?? {}).flatMap((role) =>
      roleFiles(manifest, role, chosen[manifest.id]?.[role]),
    );
    return files.length === 0 ? [] : [{ id: manifest.id, kind: 'model' as const, files }];
  }),
  ...postprocess.flatMap((model) => {
    const pinned = model.source ?? model.local;
    return pinned === undefined
      ? []
      : [
          {
            id: model.kind,
            kind: 'postprocess' as const,
            files: [
              {
                role: model.kind,
                name: model.file,
                folder: pinned.folder,
                bytes: pinned.bytes,
                sha256: model.source?.sha256,
              },
              ...(model.companions ?? []).map(({ role, file, folder, bytes, sha256 }) => ({
                role,
                name: file,
                folder,
                bytes,
                sha256,
              })),
            ],
          },
        ];
  }),
];
