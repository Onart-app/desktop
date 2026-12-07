// The diffusion-hub module's fakes: manifests built from a catalog spec, and a fake presence check.

import { ManifestSchema } from '@onart/contracts';

import type { CatalogManifest, FilePresence } from '../domain/catalog-row.ts';
import type { Manifest, UrlVariant } from '@onart/contracts';

// Fakes of the diffusion-hub module: a catalog manifest builder with exact file sizes and a presence fake (entered through
// `src/testing/index.ts`, never through the module's index).

const MIB = 1024 * 1024;
const COMMIT = 'c'.repeat(40);

/** One variant of the diffusion role in a {@link CatalogSpec}. */
export interface VariantSpec {
  readonly id: string;
  /** Size in MiB (the file's bytes are exactly this many MiB). */
  readonly mib: number;
  /** Default `official`. */
  readonly origin?: UrlVariant['origin'];
}

/** What {@link catalogManifest} builds a model from; every figure is a MiB so the fit maths reads off the page. */
export interface CatalogSpec {
  readonly id: string;
  readonly label?: string;
  readonly maker?: string;
  /** `catalog.params`, «12B»; absent = none. */
  readonly params?: string;
  readonly rank?: number;
  /** `catalog.starter`: the first run's own pick. */
  readonly starter?: true;
  readonly date?: string;
  readonly commercial?: Manifest['license']['commercial'];
  /** `license.url`; absent = none. */
  readonly licenseUrl?: string;
  /** The model card repo. */
  readonly card?: string;
  /** Default `template`. */
  readonly source?: 'template' | 'adapter';
  /** `catalog.memory.activationMb`; absent = the module's default of 1536. */
  readonly activationMb?: number;
  /** The diffusion variants, the first the default; default one `bf16` of 4096 MiB. */
  readonly variants?: readonly VariantSpec[];
  /** The text encoder's size in MiB (default 1024); 0 leaves the role out. */
  readonly encoderMib?: number;
  /** The VAE's size in MiB (default 256); 0 leaves the role out. */
  readonly vaeMib?: number;
  /** Adds a `cpu` flag to the text encoder so a job may place it on the CPU. */
  readonly cpuEncoder?: boolean;
}

/** A single-variant role: where the file is and how big, pinned like a real manifest's. */
interface SingleRole {
  readonly folder: string;
  readonly name: string;
  readonly mib: number;
  readonly cpu?: boolean;
}

/** The sources entry of a role with one official variant. */
const singleRole = ({
  folder,
  name,
  mib,
  cpu,
}: SingleRole): NonNullable<Manifest['sources']>[string] => ({
  folder,
  default: 'only',
  variants: [
    {
      id: 'only',
      label: 'ONLY',
      url: `https://huggingface.co/test/${name}/resolve/${COMMIT}/${folder}/${name}.safetensors`,
      bytes: mib * MIB,
      sha256: 'e'.repeat(64),
      origin: 'official',
      ...(cpu === true ? { cpu: true as const } : {}),
    },
  ],
});

/** `{ [key]: value }`, or nothing when the value is absent: an object that must not carry an `undefined`. */
const given = <K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> =>
  value === undefined ? {} : ({ [key]: value } as Record<K, V>);

/** The spec with the defaults of the facts it leaves out. */
function resolved(spec: CatalogSpec) {
  return {
    label: spec.id,
    maker: 'Maker',
    rank: 0,
    source: 'template' as const,
    commercial: 'yes' as const,
    variants: [{ id: 'bf16', mib: 4096 }] as readonly VariantSpec[],
    encoderMib: 1024,
    vaeMib: 256,
    ...spec,
  };
}

/** One variant of the diffusion role: a pinned file of exactly `mib` MiB, its hash told apart by its place in the list. */
const diffusionVariant = (id: string, variant: VariantSpec, at: number) => ({
  id: variant.id,
  label: variant.id.toUpperCase().slice(0, 12),
  url: `https://huggingface.co/test/${id}/resolve/${COMMIT}/diffusion_models/${id}_${variant.id}.safetensors`,
  bytes: variant.mib * MIB,
  sha256: String(at + 1)
    .repeat(64)
    .slice(0, 64),
  origin: variant.origin ?? 'official',
});

/** `{ [key]: role }` for a role of `spec.mib` MiB, nothing for a size of 0 (the model has no such role). */
const optionalRole = <K extends string>(
  key: K,
  spec: SingleRole,
): Partial<Record<K, ReturnType<typeof singleRole>>> =>
  spec.mib === 0 ? {} : ({ [key]: singleRole(spec) } as Record<K, ReturnType<typeof singleRole>>);

/** The `sources` of a spec: a diffusion role of the given variants, and a text encoder and a VAE unless their size is 0. */
function sourcesOf(spec: CatalogSpec): NonNullable<Manifest['sources']> {
  const { id, variants, encoderMib, vaeMib } = resolved(spec);
  return {
    diffusion: {
      folder: 'diffusion_models',
      default: variants[0]?.id ?? 'bf16',
      variants: variants.map((variant, at) => diffusionVariant(id, variant, at)),
    },
    ...optionalRole('textEncoder', {
      folder: 'text_encoders',
      name: `${id}_te`,
      mib: encoderMib,
      ...given('cpu', spec.cpuEncoder),
    }),
    ...optionalRole('vae', { folder: 'vae', name: `${id}_vae`, mib: vaeMib }),
  };
}

/** The template a template entry was converted from: pinned like the importer pins it. */
const templateOf = (name: string) => ({
  package: 'comfyui-workflow-templates' as const,
  version: '0.11.82' as const,
  name,
  sha256: 'd'.repeat(64),
});

/** The `catalog` block of a spec: a template block for a template entry, and only the facts the spec gives. */
function catalogOf(spec: CatalogSpec): NonNullable<Manifest['catalog']> {
  const { id, label, maker, rank, source } = resolved(spec);
  return {
    source,
    ...(source === 'template' ? { template: templateOf(id) } : {}),
    ...given('card', spec.card),
    maker,
    ...given('params', spec.params),
    description: `${label}, a test model.`,
    rank,
    ...given('starter', spec.starter),
    ...given('date', spec.date),
    ...given(
      'memory',
      spec.activationMb === undefined ? undefined : { activationMb: spec.activationMb },
    ),
    defaultsSource: 'template',
  };
}

/**
 * A valid catalog manifest of a made-up model, with a diffusion role of the given variants, a `textEncoder` and a `vae`. The
 * model is a template entry unless told otherwise; its licence is `yes`.
 */
export function catalogManifest(spec: CatalogSpec): CatalogManifest {
  const manifest = ManifestSchema.parse({
    id: spec.id,
    version: '1.0.0',
    label: resolved(spec).label,
    engine: 'fake',
    license: {
      name: 'Test licence',
      commercial: resolved(spec).commercial,
      ...(spec.licenseUrl === undefined ? {} : { url: spec.licenseUrl }),
    },
    modes: { t2i: {} },
    features: { negative: false, transparent: false, seed: true },
    limits: { minSide: 256, maxSide: 2048, multipleOf: 64 },
    defaults: { steps: 20, cfg: 4, sampler: 'euler', scheduler: 'simple' },
    profiles: {
      sketch: { longSide: 512 },
      standard: { longSide: 1024, steps: 24 },
      detail: { longSide: 1536 },
    },
    advanced: {
      steps: [1, 80],
      cfg: [1, 10],
      sampler: ['euler', 'dpmpp_2m'],
      scheduler: ['simple', 'karras'],
    },
    sources: sourcesOf(spec),
    catalog: catalogOf(spec),
  });
  return manifest as CatalogManifest;
}

/** The manifest of a made-up model that is no catalog row: {@link catalogManifest} without its `catalog` block. */
export function plainManifest(spec: CatalogSpec): Manifest {
  const json = structuredClone(catalogManifest(spec)) as Record<string, unknown>;
  delete json.catalog;
  return ManifestSchema.parse(json);
}

/** A scripted presence: which files are on the PC and which are queued; everything else is missing. */
export interface FakePresence {
  /** What `DiffusionRowsDeps.presence` takes. */
  presence(manifest: Manifest): Promise<readonly FilePresence[]>;
  /** Marks the file present (and not queued). */
  have(model: string, role: string, variant: string): void;
  /** Marks the file queued or downloading (not present). */
  queue(model: string, role: string, variant: string): void;
  /** Forgets every mark of a model. */
  clear(model: string): void;
}

/** Builds a presence fake with nothing present. */
export function makeFakePresence(): FakePresence {
  const marks = new Map<string, Map<string, { present: boolean; queued: boolean }>>();
  const of = (model: string) => {
    const found = marks.get(model) ?? new Map<string, { present: boolean; queued: boolean }>();
    marks.set(model, found);
    return found;
  };
  return {
    presence: (manifest) =>
      Promise.resolve(
        [...of(manifest.id)].map(([key, state]) => {
          const [role = '', variant = ''] = key.split('/');
          return { role, variant, ...state };
        }),
      ),
    have: (model, role, variant) => {
      of(model).set(`${role}/${variant}`, { present: true, queued: false });
    },
    queue: (model, role, variant) => {
      of(model).set(`${role}/${variant}`, { present: false, queued: true });
    },
    clear: (model) => {
      marks.delete(model);
    },
  };
}
