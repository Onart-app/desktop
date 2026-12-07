import { z } from 'zod';

import { Sha256Schema } from './ids.ts';
import { HfRepoIdSchema } from './manifest-loras.ts';

// The `catalog` block of a manifest: what makes a model a row of the
// «Дифузія» catalog. Template entries carry it from the dev-time importer; a hand adapter (Qwen) adds it to be a row too.

/**
 * The name the engine gives the small preview decoder a model's latents need (`latent_format.taesd_decoder_name`: `taesdxl_decoder`,
 * `taef1_decoder`, `lighttaew2_1`). A file serves it when the file's name starts with it (`latent_preview.py`'s own rule).
 */
export const PreviewDecoderNameSchema = z.string().regex(/^[a-z0-9_]+$/);
/** The engine's name for a preview decoder. */
export type PreviewDecoderName = z.infer<typeof PreviewDecoderNameSchema>;

/**
 * Whether the decoder file `file` (a path under the `vae_approx` folder) serves the engine's decoder `name`: the engine takes the first
 * file whose path starts with the name (`latent_preview.py`'s `get_previewer`), case and all. One rule for the studio and the window.
 */
export const servesName = (file: string, name: PreviewDecoderName): boolean =>
  file.replaceAll('\\', '/').startsWith(name);

/** The version of `comfyui-workflow-templates` the importer pins (x3): a template entry records the same one. */
export const COMFY_TEMPLATES_VERSION = '0.11.82';

/**
 * What a file of a role is for the memory judgement: the diffusion weights, an encoder, the VAE, a whole checkpoint
 * or an add-on (a LoRA the template's graph fixes in place: it patches the diffusion model, so it loads with its weights).
 */
export const ROLE_KINDS = ['diffusion', 'encoder', 'vae', 'checkpoint', 'addon'] as const;
/** What a file of a role is for the memory judgement. */
export const RoleKindSchema = z.enum(ROLE_KINDS);
/** What a file of a role is for the memory judgement. */
export type RoleKind = z.infer<typeof RoleKindSchema>;

/** The kind of a role by its name, for a role the `catalog.roles` table does not name: the manifests' common roles. */
const DEFAULT_ROLE_KINDS: Readonly<Record<string, RoleKind>> = {
  diffusion: 'diffusion',
  textEncoder: 'encoder',
  vae: 'vae',
};

/**
 * The kind of a source role: `catalog.roles` first, else by the role's name (`diffusion`, `textEncoder`, `vae`); `undefined` for a
 * role that is neither named nor common (the manifest is then refused, so core never meets one).
 */
export function catalogRoleKind(
  catalog: Pick<ManifestCatalog, 'roles'>,
  role: string,
): RoleKind | undefined {
  return catalog.roles?.[role] ?? DEFAULT_ROLE_KINDS[role];
}

/**
 * Whether a file of this role is the model's own weights (a diffusion or checkpoint file; a role of no known kind counts too), not an
 * encoder or VAE another model may share; `roles` is the model's `catalog.roles`. The one place that says it: the deletes (core,
 * the server) and the SPA's «Видалити» both ask here.
 */
export function holdsOwnWeights(roles: ManifestCatalog['roles'], role: string): boolean {
  const kind = catalogRoleKind(roles === undefined ? {} : { roles }, role);
  return kind === undefined || kind === 'diffusion' || kind === 'checkpoint';
}

/**
 * Where a catalog entry's graph comes from: a ComfyUI template the importer converted, a hand-written adapter, a model file of the
 * user's own that runs on the graph of the family its header names (`local`), or a checkpoint of a Hugging Face repo the studio
 * installed, which runs on its family's graph the same way (`hub`).
 */
export const CATALOG_SOURCES = ['template', 'adapter', 'local', 'hub'] as const;

/** The maker of every model file of the user's own (`catalog.maker`): an id the SPA words, the filter's one value for them. */
export const LOCAL_MAKER = 'own-file';

/** The `catalog.rank` of a model file of the user's own, runnable or not: after every built model, before the templates that did not build. */
export const LOCAL_RANK = 50_000;

/** The template an entry was converted from, pinned by package version, name and the sha256 of the workflow file. */
export const CatalogTemplateSchema = z.strictObject({
  package: z.literal('comfyui-workflow-templates'),
  /** The version of the templates package the index was read from (the wheel the entry was built from). */
  version: z.string().min(1),
  name: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
/** The template an entry was converted from. */
export type CatalogTemplate = z.infer<typeof CatalogTemplateSchema>;

/**
 * The architecture signature of an entry's main file, read from its safetensors header with no tensor byte: `exact` is
 * the sha256 of the diffusion part's sorted `key:shape` lines (the quant bookkeeping left out, `__metadata__.config.transformer`
 * added), `names` the sha256 of its sorted keys. A file of the same `exact` is the same family; of the same `names` only, a likely
 * one that is never taken without a press. Not a field a frame key reads.
 */
export const FileSignatureSchema = z.strictObject({ exact: Sha256Schema, names: Sha256Schema });
/** The architecture signature of a model file. */
export type FileSignature = z.infer<typeof FileSignatureSchema>;

/**
 * The `catalog` block. `maker` and `params` («Black Forest Labs», «12B») feed the card and the filter; `description` is the
 * template's own text (English, shown like a README); `rank` orders the `popular` sort (small first); `card` is the Hugging Face repo
 * of «Відкрити сторінку», its README and pictures; `roles` names the kind of a source role when its name does not say
 * (`diffusion`, `textEncoder` → encoder and `vae` are known); `memory.activationMb` is the allowance for activations (default 1536);
 * `defaultsSource` says whether the recommended values were read from the template or the model card; `previewDecoder` is the
 * engine's decoder name for the model's family, read from the engine's source by hand: a hint that improves the answer before the
 * model has ever been loaded (what the engine reports for a held model wins) and never gates anything; `signature` is the
 * architecture signature of the main file, absent until the build has read its header; `family` is, on a `local` or `hub` model, the id of
 * the entry whose graph it runs on (absent: the generic checkpoint graph).
 */
export const ManifestCatalogSchema = z
  .strictObject({
    source: z.enum(CATALOG_SOURCES),
    template: CatalogTemplateSchema.optional(),
    card: HfRepoIdSchema.optional(),
    maker: z.string().min(1),
    params: z.string().min(1).optional(),
    description: z.string().min(1),
    rank: z.int().nonnegative(),
    /** Set on the model the first run offers first, where this PC can run it: the catalog's own mark, never a name in code. */
    starter: z.literal(true).optional(),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    roles: z.record(z.string().min(1), RoleKindSchema).optional(),
    memory: z.strictObject({ activationMb: z.int().positive().optional() }).optional(),
    defaultsSource: z.enum(['template', 'card']),
    previewDecoder: PreviewDecoderNameSchema.optional(),
    signature: FileSignatureSchema.optional(),
    family: z.string().min(1).optional(),
    /**
     * Set on a model distilled to one step count: `steps` is its makers' count and `source` the page that says so. Its steps range is that
     * count alone and its three built-in profiles run it (`builtInProfileSteps`); absent: the model takes a range of steps.
     */
    distilled: z.strictObject({ steps: z.int().positive(), source: z.url() }).optional(),
  })
  .superRefine((catalog, ctx) => {
    if (catalog.source === 'template' && catalog.template === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['template'],
        message: 'catalog.source "template" needs catalog.template',
      });
    }
    if (catalog.source !== 'template' && catalog.template !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['template'],
        message: 'catalog.template belongs to catalog.source "template" only',
      });
    }
    if (catalog.source !== 'local' && catalog.source !== 'hub' && catalog.family !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['family'],
        message: 'catalog.family belongs to catalog.source "local" or "hub" only',
      });
    }
  });
/** The `catalog` block of a manifest. */
export type ManifestCatalog = z.infer<typeof ManifestCatalogSchema>;
