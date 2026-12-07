import { common } from '../../common.ts';
import { hubWords } from '../shared/lib/hub-words.ts';
import { frame } from './frame.ts';
import { memory } from './memory.ts';
import { modelFiles } from './model-files.ts';

/** The Ukrainian words of `web/entities/diffusion`. */
export const diffusion = {
  /** The modes a model offers as tags: the short word and the full name for the tooltip. */
  modes: {
    // The short tags: «text» = draws from text, «start» = begins from a start image (img2img), «area» = edits a painted area (inpainting); one short word each.
    t2i: { text: 'текст', hint: 'Текст у кадр' },
    edit: { hint: common.editing },
    ref: { text: 'зразки', hint: 'За зразками' },
    img2img: { text: 'старт', hint: 'Кадр у кадр: стартове зображення' },
    inpaint: { text: 'ділянка' },
  },
  /** The tags and hovers of a row. */
  row: {
    /** The hover of the mark on a template the studio cannot build yet (`reason` is the studio's Ukrainian reason). */
    unbuilt: (reason: string): string => `Ще не зібрати: ${reason}`,
    /** The folder a file of his own lies in, and what the folder means. */
    folderWhole: (folder: string): string => `Тека: ${folder} — повний файл`,
    // Detail line: the file holds only the diffusion part; encoders and VAE are separate files.
    folderPart: (folder: string): string => `Тека: ${folder} — лише дифузійна частина`,
    /** A family and, in brackets, how it is known. */
    family: (name: string, how: string | undefined): string =>
      `Родина: ${name}${how === undefined ? '' : ` (${how})`}`,
    maker: (name: string): string => `Розробник: ${name}`,
    noGpu: 'відеокарту не визначено',
  },
  /** The word of a download that failed or waits (the file listing's own word for the group). */
  slot: {
    failed: modelFiles.state.failed,
    queued: frame.job.state.queued,
  },
  /** The lines of a repo's files. */
  hub: {
    unread: 'не прочитано',
    unreadHint: 'Заголовок файлу ще не прочитано',
    forCard: 'для картки',
    forCardHint: 'За цим файлом картка судить про розмір і памʼять',
  },
  /** What a model file of his own says of its family. */
  local: {
    genericGraph: 'типовий граф',
    fromFile: 'прочитано з файлу',
    chosen: 'обрано вами',
    notChosen: 'не обрано',
    similarTo: (name: string): string => `схоже на ${name}`,
    auto: memory.acts.auto,
  },
  /** The icons after a row's name. */
  marks: {
    unverified: 'Не перевірено: на цьому ПК ще не було кадру з цією моделлю',
    locked: 'Потрібен токен Hugging Face: додайте його в налаштуваннях',
  },
  /** The rows of the parameters tab. */
  params: {
    sampler: 'Семплер',
    scheduler: 'Планувальник',
    steps: frame.params.steps,
  },
  /** Why a model cannot run, worded from the studio's code (`node` is a template's class, `label` a family's own name). */
  cause: {
    engineUpdate: (node: string | undefined): string =>
      node === undefined
        ? hubWords.needsEngineMark
        : `${hubWords.needsEngineMark}: немає вузла ${node}`,
    shape: (node: string | undefined): string =>
      `Цей шаблон ще не вміємо зібрати у модель${node === undefined ? '' : ` (вузол ${node})`}`,
    twoSamplers:
      'Шаблон готує допоміжну картинку власною моделлю (у ньому два семплери): так ще не вміємо',
    noText: 'У шаблоні немає тексту для запиту: умови беруться з файла чи окремої моделі',
    noSampler: 'Це не створення зображення: у шаблоні немає семплера',
    gated: 'Файли моделі закриті на Hugging Face: потрібен вхід із дозволом автора',
    fileMissing: 'Файл моделі зник з Hugging Face або змінив назву',
    noHash: 'Hugging Face не дає розмір і хеш файла моделі',
    foreignUrl: 'Файл моделі лежить не на Hugging Face',
    ambiguousRepo: 'Файл моделі є у кількох сховищах Hugging Face',
    hashing: 'Рахую відбиток файлу',
    unread: 'Родину не прочитано',
    bareInCheckpoints: 'Лише дифузійна частина: її місце в diffusion_models',
    half: 'У файлі бракує кодувальника або VAE',
    format: 'У цьому форматі родину не прочитати',
    shard: 'Частина багатофайлової моделі',
    lora: 'Це LoRA',
    foreign: 'Формат файлу, який рушій не читає',
    part: (part: string): string => `Це частина моделі: ${part}`,
    needsParts: 'Для цієї родини бракує окремих кодувальників і VAE',
    twoFolders: 'Файл із такою назвою лежить у двох теках',
    unreadable: 'Заголовок файлу не прочитано',
    similar: (label: string): string => `Схоже на ${label}, але форма файлу інша`,
    diffusers: 'Лише формат Diffusers',
    noFile: 'Немає файлу моделі, який рушій читає',
    /** What a part of a model is called; a part with no name is just a model. */
    parts: {
      encoder: 'текстовий кодувальник',
      vae: 'VAE',
      controlnet: 'ControlNet',
      unnamed: common.modelNoun,
    },
  },
  /** What each sampler and scheduler gives, in a few plain words, keyed by the engine's own name. */
  sampling: {
    samplers: {
      euler: 'швидкий і стабільний',
      euler_ancestral: 'щоразу інший результат',
      heun: 'точніший, повільніший',
      dpmpp_2m: 'чіткі деталі',
      dpmpp_2m_sde: 'мʼякший, повільніший',
      res_multistep: 'плавний, для нових моделей',
      uni_pc: 'менше кроків',
    },
    schedulers: {
      simple: 'рівні кроки',
      normal: 'лінійні кроки',
      karras: 'більше кроків наприкінці, дрібні деталі',
      sgm_uniform: 'рівні кроки за шумом',
      beta: 'більше кроків на початку й наприкінці',
      exponential: 'шум спадає швидко',
    },
    others: 'Інші',
    backToModel: (own: string): string => `Як у моделі: ${own}`,
  },
};
