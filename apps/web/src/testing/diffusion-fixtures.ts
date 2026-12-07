import { demoCatalog } from './diffusion-catalog.ts';
import { gib, missingTargets, presentIn, presentTargets } from './fake-models.ts';
import { fakeModelsStudio } from './models-studio.ts';

import type { ModelsStudio } from './models-studio.ts';
import type { FitTier, ModelFileInfo, ModelTargetFiles } from '@onart/contracts';

/** The model ids of the catalog fixture that have a file listing (the rest of `demoEntries` has none: nothing of them is on disk). */
export const FLUX = 'flux-schnell';
export const ZIMAGE = 'z-image-turbo';

/** One variant of a role. */
interface Quant {
  id: string;
  label: string;
  name: string;
  size: number;
  default?: true;
  fit: FitTier;
}

const file = (role: string, folder: string, quant: Quant): ModelFileInfo => ({
  role,
  name: quant.name,
  folder,
  bytes: gib(quant.size),
  status: { state: 'missing' },
  variant: {
    id: quant.id,
    label: quant.label,
    origin: 'official',
    cpu: false,
    default: quant.default === true,
    chosen: quant.default === true,
    fit: quant.fit,
  },
});

/**
 * FLUX.1 schnell as `models.files` lists it for a catalog model: the diffusion model as FP8 (11,9GB, the default, fits the card) and BF16 (23,8GB, fits
 * only with the RAM) and its VAE (0,3GB); everything missing.
 */
const fluxTargets = (): ModelTargetFiles => ({
  id: FLUX,
  kind: 'model',
  complete: false,
  files: [
    file('diffusion', 'diffusion_models', {
      id: 'fp8',
      label: 'FP8',
      name: 'flux1-schnell-fp8.safetensors',
      size: 11.9,
      default: true,
      fit: 'full',
    }),
    file('diffusion', 'diffusion_models', {
      id: 'bf16',
      label: 'BF16',
      name: 'flux1-schnell.safetensors',
      size: 23.8,
      fit: 'partial',
    }),
    file('vae', 'vae', {
      id: 'bf16',
      label: 'BF16',
      name: 'ae.safetensors',
      size: 0.3,
      default: true,
      fit: 'full',
    }),
  ],
});

/** Z-Image-Turbo with one file (11,5GB), present: the model is installed. */
const zImageTargets = (vaeMissing: boolean): ModelTargetFiles => {
  const diffusion = file('diffusion', 'diffusion_models', {
    id: 'bf16',
    label: 'BF16',
    name: 'z_image_turbo_bf16.safetensors',
    size: 11.5,
    default: true,
    fit: 'full',
  });
  return {
    id: ZIMAGE,
    kind: 'model',
    complete: !vaeMissing,
    files: [
      { ...diffusion, status: presentIn(diffusion.name, diffusion.folder) },
      ...(vaeMissing
        ? [
            file('vae', 'vae', {
              id: 'bf16',
              label: 'BF16',
              name: 'ae.safetensors',
              size: 0.3,
              default: true,
              fit: 'full',
            }),
          ]
        : []),
    ],
  };
};

/**
 * A studio for the «Моделі зображень» section: Qwen-Image 2.1 and the post-processing as in «Моделі» (everything missing, or on disk with `qwenOnDisk`: its «Параметри» then show), Z-Image-Turbo without its VAE with `zimageVaeMissing` (own weights here, the set not whole), FLUX.1 schnell (missing) and Z-Image-Turbo (on
 * disk), and the demo catalog of six models on a 12 GB card with 64 GB of RAM. The test changes `catalog` before it opens the section.
 */
export function fakeDiffusionStudio(
  options: { qwenOnDisk?: boolean; zimageVaeMissing?: boolean } = {},
): ModelsStudio {
  const base = options.qwenOnDisk === true ? presentTargets() : missingTargets();
  const studio = fakeModelsStudio([
    ...base,
    fluxTargets(),
    zImageTargets(options.zimageVaeMissing === true),
  ]);
  studio.catalog = demoCatalog();
  return studio;
}
