import { common } from '../../common.ts';
import { diffusion } from './diffusion.ts';
import { llm } from './llm.ts';
import { memory } from './memory.ts';
import { modelFiles } from './model-files.ts';
import { workspace } from './workspace.ts';

/** The Ukrainian words of `web/entities/helpers`. */
export const helpers = {
  /** The degrid row's title and its one line, and the three words of its choice. */
  grid: {
    title: 'Прибирати сітку після збільшення',
    // Under the switch: Auto removes the grid only for models that leave one.
    description: 'Авто діє лише на моделях, що лишають сітку',
    auto: memory.place.auto,
    on: 'Завжди',
    off: common.never,
    /** The history row of a change of the choice (`word` is the choice's). */
    changed: (word: string): string => `Сітка: ${word}`,
  },
  /** The meta of the studio's default model in a cell's menu. */
  defaultWord: 'типова',
  /** The meta of a model whose file is not on this PC. */
  noFile: modelFiles.state.absent,
  /** What a cell's download icon says: the chosen file is not here. */
  notHere: 'Файла немає на цьому ПК: його завантажують у каталозі',
  /** Why a row has no «Встановити» or no run, in a few words. */
  reasons: {
    'engine-unreadable': 'Рушій не читає',
    'no-direct-file': 'Файл лише на сторінці моделі',
    'not-a-model': 'Не модель цього виду',
    subfolder: 'Рушій бере її лише з основної папки',
  },
  /** A row's reason with the architecture or the variant it names: «Рушій не читає: srformer». */
  reasonWith: (reason: string, detail: string): string => `${reason}: ${detail}`,
  /** The fact line of a refusal that found no model. */
  notFound: llm.refusals.noDetail,
  /** What pictures a model is for, by what its tags name. */
  subjects: {
    photo: 'фото',
    anime: 'аніме',
    cartoon: 'мультфільми',
    manga: 'манга',
    faces: 'обличчя',
    text: diffusion.modes.t2i.text,
    pixelArt: 'піксель-арт',
    games: 'ігри',
    textures: 'текстури',
    cgi: '3D-графіка',
    aiGenerated: 'ШІ-зображення',
    video: 'відео',
    general: 'універсальна',
  },
  /** What a model fixes, by what its tags name. */
  tasks: {
    restoration: memory.row.causes.recovery,
    compression: 'стиснення',
    noise: 'шум',
    blur: 'розмиття',
    halos: 'ореоли',
    dither: 'дизеринг',
    halftone: 'растр',
    banding: 'смуги',
    antiAliasing: 'згладжування',
    colors: 'кольори',
    inpainting: 'домальовування',
    textureGeneration: 'генерація текстур',
    pretrained: 'основа для навчання',
    research: 'дослідницька',
  },
  /** The hovers of the subject fact and of the task fact. */
  subjectHint: 'Для зображень',
  taskHint: 'Виправляє',
  /** What a model cell reads while no model of its kind is installed, and the first row of its menu. */
  none: workspace.look.noIcons,
  noModels: 'Немає моделей',
  /** The way to the catalog «Допоміжні моделі» from a cell's menu and from a frame act that needs a model. */
  findInCatalog: 'Знайти в каталозі',
  /** The meta of a frame act that needs a model of its kind, none installed. */
  noModel: 'Немає моделі',
  /** The decoders' fit facet: the popover's name, its first value, and a row's line. */
  decoder: {
    forLabel: 'Для моделі',
    forAny: 'Сумісні зі встановленими',
    fits: (list: string): string => `Для: ${list}`,
    enginePreview: 'перегляд рушія',
    noDecoder: 'без декодера',
  },
  /** The popover's names of the fields the helper catalog has of its own. */
  fields: {
    scale: common.scale,
    architecture: 'Архітектура',
    tag: 'Тег',
  },
  /** The sorts the helper catalog has of its own. */
  sorts: {
    name: 'За назвою',
    size: 'За розміром',
  },
  /** The tags of a card. */
  row: {
    unspecifiedLicense: 'не вказана',
    /** The download button of a model whose file size the catalog does not know: the mark it shows in the size's place, and the words behind it in the tooltip. */
    sizeUnknown: { mark: '?', hint: 'розмір невідомий' },
    scale: (scale: string): string => `Масштаб: ×${scale}`,
    /** The mark of a model of several files that has one of them: «Бракує файлу: seedvr2_ema_vae_fp16.safetensors». */
    absent: (files: string): string => `Бракує файлу: ${files}`,
  },
};
