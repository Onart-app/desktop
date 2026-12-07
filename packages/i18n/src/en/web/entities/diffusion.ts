import { common } from '../../common.ts';
import { hubWords } from '../shared/lib/hub-words.ts';
import { frame } from './frame.ts';
import { memory } from './memory.ts';
import { modelFiles } from './model-files.ts';

import type { diffusion as ukSibling } from '../../../uk/web/entities/diffusion.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/diffusion`. */
export const diffusion = {
  modes: {
    t2i: { text: 'text', hint: 'Text to frame' },
    edit: { hint: 'Editing' },
    ref: { text: 'references', hint: 'From references' },
    img2img: { text: 'start', hint: 'Frame to frame: a starting image' },
    inpaint: { text: 'area' },
  },
  row: {
    unbuilt: (reason: string): string => `Cannot be built yet: ${reason}`,
    folderWhole: (folder: string): string => `Folder: ${folder} — the whole file`,
    folderPart: (folder: string): string => `Folder: ${folder} — the diffusion part only`,
    family: (name: string, how: string | undefined): string =>
      `Family: ${name}${how === undefined ? '' : ` (${how})`}`,
    maker: (name: string): string => `Maker: ${name}`,
    noGpu: 'graphics card not detected',
  },
  slot: {
    failed: modelFiles.state.failed,
    queued: frame.job.state.queued,
  },
  hub: {
    unread: 'not read',
    unreadHint: 'The file header has not been read yet',
    forCard: 'for the card',
    forCardHint: 'The card judges size and memory by this file',
  },
  local: {
    genericGraph: 'generic graph',
    fromFile: 'read from the file',
    chosen: 'chosen by you',
    notChosen: 'not chosen',
    similarTo: (name: string): string => `looks like ${name}`,
    auto: memory.acts.auto,
  },
  marks: {
    unverified: 'Not verified: no frame has been made with this model on this PC yet',
    locked: 'A Hugging Face token is needed: add it in settings',
  },
  params: {
    sampler: 'Sampler',
    scheduler: 'Scheduler',
    steps: frame.params.steps,
  },
  cause: {
    engineUpdate: (node: string | undefined): string =>
      node === undefined
        ? hubWords.needsEngineMark
        : `${hubWords.needsEngineMark}: no node ${node}`,
    shape: (node: string | undefined): string =>
      `We cannot build this template into a model yet${node === undefined ? '' : ` (node ${node})`}`,
    twoSamplers:
      'The template makes a helper picture with a model of its own (it has two samplers): not supported yet',
    noText:
      'The template has no text for a request: its conditions come from a file or a separate model',
    noSampler: 'This does not make an image: the template has no sampler',
    gated: 'The model files are gated on Hugging Face: sign in with the author’s permission',
    fileMissing: 'The model file is gone from Hugging Face or was renamed',
    noHash: 'Hugging Face does not give the size and hash of the model file',
    foreignUrl: 'The model file is not on Hugging Face',
    ambiguousRepo: 'The model file is in several Hugging Face repos',
    hashing: 'Reading the file’s fingerprint',
    unread: 'The family is not read',
    bareInCheckpoints: 'The diffusion part only: it belongs in diffusion_models',
    half: 'The file lacks an encoder or a VAE',
    format: 'The family cannot be read in this format',
    shard: 'A part of a multi-file model',
    lora: 'This is a LoRA',
    foreign: 'A file format the engine does not read',
    part: (part: string): string => `This is a part of a model: ${part}`,
    needsParts: 'This family lacks separate encoders and a VAE',
    twoFolders: 'A file with this name lies in two folders',
    unreadable: 'The file header is not read',
    similar: (label: string): string => `Looks like ${label}, but the file’s shape differs`,
    diffusers: 'The Diffusers format only',
    noFile: 'There is no model file the engine reads',
    parts: {
      encoder: 'text encoder',
      vae: 'VAE',
      controlnet: 'ControlNet',
      unnamed: common.modelNoun,
    },
  },
  sampling: {
    samplers: {
      euler: 'fast and stable',
      euler_ancestral: 'a different result every time',
      heun: 'more precise, slower',
      dpmpp_2m: 'sharp details',
      dpmpp_2m_sde: 'softer, slower',
      res_multistep: 'smooth, for new models',
      uni_pc: 'fewer steps',
    },
    schedulers: {
      simple: 'even steps',
      normal: 'linear steps',
      karras: 'more steps at the end, fine details',
      sgm_uniform: 'even steps by noise',
      beta: 'more steps at the start and the end',
      exponential: 'noise falls fast',
    },
    others: 'Others',
    backToModel: (own: string): string => `As in the model: ${own}`,
  },
} satisfies Words<typeof ukSibling>;
