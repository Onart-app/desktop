import { w } from '../../shared/i18n/index.ts';
import { HUB_DOWNLOAD_REFUSALS, refusalLine, sourceWords } from '../../shared/lib/index.ts';

import type { IconName } from '../../shared/ui/index.ts';
import type { DegridMode, HelperKind, HelperReason } from '@onart/contracts';

const t = () => w().web.entities.helpers;

/** The icon of each kind: the placeholder on a model's page. */
export const KIND_ICONS: Readonly<Record<HelperKind, IconName>> = {
  'preview-decoder': 'preview-decoder',
  cutout: 'cutout',
  restorer: 'clean',
  upscaler: 'upscale',
};

/** The degrid row's title. */
export const gridTitle = (): string => t().grid.title;

/** The degrid row's one line. */
export const gridDescription = (): string => t().grid.description;

/** What a cell's download icon says when the chosen file is not here. */
export const notHere = (): string => t().notHere;

/** What a model cell reads with no model of its kind. */
export const noneWord = (): string => t().none;

/** The way to the catalog «Допоміжні моделі». */
export const findInCatalog = (): string => t().findInCatalog;

/** The meta of a frame act that needs a model. */
export const noModelWord = (): string => t().noModel;

/** The three words of the degrid choice, read from the tree when asked. */
export const GRID_WORDS: Readonly<Record<DegridMode, string>> = {
  get auto() {
    return t().grid.auto;
  },
  get on() {
    return t().grid.on;
  },
  get off() {
    return t().grid.off;
  },
};

/** The meta of the studio's default model in a cell's menu. */
export const defaultWord = (): string => t().defaultWord;

/** The meta of a model whose file is not on this PC. */
export const noFileWord = (): string => t().noFile;

/** Why a row has no «Встановити» or no run, in a few words; `detail` names the architecture or the variant. */
const reasonOf = (reason: HelperReason): string => t().reasons[reason];

/** A row's reason as one line: «Рушій не читає: srformer». */
export const reasonWord = (reason: HelperReason, detail: string | undefined): string =>
  detail === undefined ? reasonOf(reason) : t().reasonWith(reasonOf(reason), detail);

/** Why `helpers.download` refused: the row's own reasons and the hub's shared ones. */
const refusals = (): Readonly<Record<string, string>> => ({
  ...HUB_DOWNLOAD_REFUSALS,
  'engine-unreadable': reasonOf('engine-unreadable'),
  'no-direct-file': reasonOf('no-direct-file'),
  'not-a-model': reasonOf('not-a-model'),
});

/** The one fact line for a refused `helpers.download`, read from the error's code and typed reason (never its English message). */
export const refusalOf = (error: unknown): string =>
  sourceWords(error) ??
  refusalLine(error, { codes: { NOT_FOUND: t().notFound }, reasons: refusals() });

/** What a cell reads while its model's name has not arrived: a quiet mark that keeps the cell's height. */
export const PENDING_WORD = '…';

/** What a model's subject tag is worded as, by OpenModelDB's subject tags (the key of `subjects` in the tree); a tag not listed is left out. */
const SUBJECT_KEYS = {
  photo: 'photo',
  anime: 'anime',
  cartoon: 'cartoon',
  manga: 'manga',
  faces: 'faces',
  text: 'text',
  'pixel-art': 'pixelArt',
  'game-screenshots': 'games',
  'game-textures': 'textures',
  dds: 'textures',
  cgi: 'cgi',
  'ai-generated': 'aiGenerated',
  'video-frame': 'video',
  'general-upscaler': 'general',
} as const;

/** What a task tag is worded as, by OpenModelDB's task tags (the key of `tasks` in the tree); a tag not listed is left out. */
const TASK_KEYS = {
  restoration: 'restoration',
  jpeg: 'compression',
  'compression-removal': 'compression',
  denoise: 'noise',
  deblur: 'blur',
  dehalo: 'halos',
  dedither: 'dither',
  dehalftone: 'halftone',
  debanding: 'banding',
  'anti-aliasing': 'antiAliasing',
  colorization: 'colors',
  inpainting: 'inpainting',
  'texture-generation': 'textureGeneration',
  pretrained: 'pretrained',
  research: 'research',
} as const;

/** What pictures a model is for, by OpenModelDB's subject tags. */
const subjectTable = (): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(SUBJECT_KEYS).map(([tag, key]) => [tag, t().subjects[key]]));

/** What a model fixes, by OpenModelDB's task tags. */
const taskTable = (): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(TASK_KEYS).map(([tag, key]) => [tag, t().tasks[key]]));

/** The words of a model's tags found in `table`, in the tags' order, each word once. */
const wordsOf = (tags: readonly string[], table: Readonly<Record<string, string>>): string[] => [
  ...new Set(tags.flatMap((tag) => (Object.hasOwn(table, tag) ? [table[tag] ?? tag] : []))),
];

/** The pictures a model is for, in words (every subject tag it has that has a word). */
export const subjectWords = (tags: readonly string[]): string[] => wordsOf(tags, subjectTable());

/** What a model fixes, in words (every task tag it has that has a word). */
export const taskWords = (tags: readonly string[]): string[] => wordsOf(tags, taskTable());

/** The hover of the subject fact: the name of the fact and every subject in words. */
export const subjectHint = (): string => t().subjectHint;

/** Every tag a card says in words, with its word: what the filter's «Тег» reads. */
export const tagWords = (): Readonly<Record<string, string>> => ({
  ...subjectTable(),
  ...taskTable(),
});

/** The hover of the task fact: the name of the fact and everything the model fixes in words. */
export const taskHint = (): string => t().taskHint;

/** The first row of a model cell's menu while no model of its kind is installed. */
export const noModelsWord = (): string => t().noModels;
