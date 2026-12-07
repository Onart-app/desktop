import { writeAtomic } from '../files/atomic-file.ts';

/** What the engine's `extra_model_paths.yaml` lists. */
export interface ModelPathsSpec {
  /** Model roots in search order; each is read in the standard ComfyUI subfolder layout. */
  readonly roots: readonly string[];
  /** `loras` folders that are no root's (the drop folder): each is listed as a `loras` folder. */
  readonly extraLoraFolders: readonly string[];
  /** The engine's own `custom_nodes` folder. */
  readonly customNodes: string;
}

/** A YAML single-quoted scalar: quotes doubled, so a Windows path stays literal. */
const quote = (value: string): string => `'${value.replaceAll("'", "''")}'`;

/**
 * Every model folder the pinned engine (v0.40.0) registers in its `folder_paths.py`, each with the other subfolders it reads
 * under the same name (the engine's own aliases). Captured from the pinned checkout; a new engine pin re-reads it. The paths
 * the engine builds from its base rather than from `models/` (`custom_nodes`, `datasets`) are not model folders and are left
 * out. A root that lacks a folder costs nothing: the engine lists it empty.
 */
const ENGINE_MODEL_FOLDERS: Readonly<Record<string, readonly string[]>> = {
  checkpoints: [],
  configs: [],
  loras: [],
  vae: [],
  text_encoders: ['clip'],
  diffusion_models: ['unet'],
  clip_vision: [],
  style_models: [],
  embeddings: [],
  diffusers: [],
  vae_approx: [],
  controlnet: ['t2i_adapter'],
  gligen: [],
  upscale_models: [],
  latent_upscale_models: [],
  hypernetworks: [],
  photomaker: [],
  classifiers: [],
  model_patches: [],
  audio_encoders: [],
  background_removal: [],
  frame_interpolation: [],
  geometry_estimation: [],
  optical_flow: [],
  detection: [],
};

/** One folder of a root as the file lists it: a single name, or a block of the name and its aliases. */
const folderLine = (name: string, aliases: readonly string[]): string =>
  aliases.length === 0 ? `${name}: ${name}` : `${name}: |\n  ${[name, ...aliases].join('\n  ')}`;

/** The subfolders of one model root: all of the engine's folders. */
const ROOT_LAYOUT = Object.entries(ENGINE_MODEL_FOLDERS).map(([name, aliases]) =>
  folderLine(name, aliases),
);

/**
 * Renders the file: one section per model root (none `is_default`, so ComfyUI saves nothing
 * there), one per extra `loras` folder and the `custom_nodes` one. Pure.
 */
export const renderModelPaths = (spec: ModelPathsSpec): string => {
  const sections = [
    ...spec.roots.map(
      (root, index) =>
        `root_${String(index)}:\n  base_path: ${quote(root)}\n` +
        ROOT_LAYOUT.map((line) => `  ${line.replaceAll('\n', '\n  ')}`).join('\n'),
    ),
    ...spec.extraLoraFolders.map(
      (folder, index) => `lora_${String(index)}:\n  base_path: ${quote(folder)}\n  loras: .`,
    ),
    `onart:\n  custom_nodes: ${quote(spec.customNodes)}`,
  ];
  return (
    '# Written by the Onart server before every engine start from config.json. ' +
    'Edit the config, not this file.\n\n' +
    `${sections.join('\n\n')}\n`
  );
};

/**
 * Writes `file` atomically (temp file in the same folder, then rename), so an engine that
 * starts at the same moment never reads half a file. Only `file` and its temp are touched.
 */
export const writeModelPaths = (file: string, spec: ModelPathsSpec): Promise<void> =>
  writeAtomic(file, renderModelPaths(spec));

/**
 * The subfolders of a root the engine reads `folder` from, in the order it searches them: the folder, then its aliases (`unet` for
 * `diffusion_models`). A folder the engine has no aliases for is itself alone.
 */
export const engineFolders = (folder: string): readonly string[] => [
  folder,
  ...(ENGINE_MODEL_FOLDERS[folder] ?? []),
];
