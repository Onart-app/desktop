import { diffusion } from './diffusion.ts';
import { llm } from './llm.ts';
import { memory } from './memory.ts';
import { modelFiles } from './model-files.ts';
import { workspace } from './workspace.ts';

import type { helpers as ukSibling } from '../../../uk/web/entities/helpers.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/helpers`. */
export const helpers = {
  grid: {
    title: 'Remove the grid after upscaling',
    description: 'Auto acts only on models that leave a grid',
    auto: memory.place.auto,
    on: 'Always',
    off: 'Never',
    changed: (word: string): string => `Grid: ${word}`,
  },
  defaultWord: 'default',
  noFile: modelFiles.state.absent,
  notHere: 'The file is not on this PC: download it in the catalog',
  reasons: {
    'engine-unreadable': 'The engine cannot read it',
    'no-direct-file': 'The file is only on the model page',
    'not-a-model': 'Not a model of this kind',
    subfolder: 'The engine takes it only from the main folder',
  },
  reasonWith: (reason: string, detail: string): string => `${reason}: ${detail}`,
  notFound: llm.refusals.noDetail,
  subjects: {
    photo: 'photos',
    anime: 'anime',
    cartoon: 'cartoons',
    manga: 'manga',
    faces: 'faces',
    text: diffusion.modes.t2i.text,
    pixelArt: 'pixel art',
    games: 'games',
    textures: 'textures',
    cgi: '3D graphics',
    aiGenerated: 'AI images',
    video: 'video',
    general: 'general',
  },
  tasks: {
    restoration: memory.row.causes.recovery,
    compression: 'compression',
    noise: 'noise',
    blur: 'blur',
    halos: 'halos',
    dither: 'dithering',
    halftone: 'halftone',
    banding: 'banding',
    antiAliasing: 'anti-aliasing',
    colors: 'colors',
    inpainting: 'inpainting',
    textureGeneration: 'texture generation',
    pretrained: 'a base for training',
    research: 'research',
  },
  subjectHint: 'For images',
  taskHint: 'Fixes',
  none: workspace.look.noIcons,
  noModels: 'No models',
  findInCatalog: 'Find in the catalog',
  noModel: 'No model',
  decoder: {
    forLabel: 'For model',
    forAny: 'Compatible with the installed ones',
    fits: (list: string): string => `For: ${list}`,
    enginePreview: 'engine preview',
    noDecoder: 'no decoder',
  },
  fields: {
    scale: 'Scale',
    architecture: 'Architecture',
    tag: 'Tag',
  },
  sorts: {
    name: 'By name',
    size: 'By size',
  },
  row: {
    unspecifiedLicense: 'not specified',
    sizeUnknown: { mark: '?', hint: 'size unknown' },
    scale: (scale: string): string => `Scale: ×${scale}`,
    absent: (files: string): string => `A file is missing: ${files}`,
  },
} satisfies Words<typeof ukSibling>;
