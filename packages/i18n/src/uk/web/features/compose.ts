import { common } from '../../common.ts';
import { memory } from '../entities/memory.ts';
import { workspace } from '../entities/workspace.ts';
import { plural } from '../shared/lib/plural.ts';
import { frameActions } from './frame-actions.ts';

/** What each panel field is called in a history row («Параметри: розмір, кроки», «Агент: промпт, модель»). */
const field = {
  prompt: 'промпт',
  negative: 'негатив',
  profile: 'профіль',
  aspect: 'формат',
  size: 'розмір',
  count: 'кількість',
  steps: 'кроки',
  sampler: 'семплер',
  scheduler: 'планувальник',
  params: 'параметри',
  modelParams: 'параметри моделі',
  images: 'зображення',
  style: 'стиль',
  seed: 'сид',
  refs: 'референси',
  init: 'основа',
  transparent: 'прозорий фон',
  transparency: 'прозорість',
  frameParams: 'параметри кадру',
  refine: 'деталізація',
};

/** The strength of the prompt, which the profile's cfg sets: named by the toasts of «Рекомендовані налаштування LoRA» and «Той самий кадр на іншій моделі». */
const promptStrength = 'сила промту';

/** The Ukrainian words of `web/features/compose`: the composer's toasts, refusals, history rows and chip captions. */
export const compose = {
  /** «Застосувати параметри» finds the model list unread. */
  paramsListNotReady: 'Список моделей ще не готовий',
  /** «Застосувати параметри»: the frame's model is not among the installed ones. */
  frameModelGone: 'Моделі кадру немає',
  paramsNotRead: 'Параметри не прочитано',
  /** A frame with no generation parameters to take (imported, or a model with no plain mode). */
  noParams: 'У кадру немає параметрів',
  /** The toast of «Застосувати параметри». */
  paramsApplied: 'Параметри кадру в панелі',
  /** The toast of layout boxes set on the base from the viewer's area editor. */
  boxesSet: 'Рамки задано',
  /** The toast of a move that changes the base (`label` is the base chip's caption). */
  frameTo: (label: string): string => `Кадр → ${label}`,
  /** The one answer to taking an attached item off the draft (`what` names it). */
  removed: (what: string): string => `Прибрано: ${what}`,
  replaced: (name: string): string => `Замінено: «${name}»`,
  /** The user's own profiles: each act's toast and history row. */
  profile: {
    saved: (name: string): string => `Профіль збережено: «${name}»`,
    updated: (name: string): string => `Профіль оновлено: «${name}»`,
    renamed: (name: string): string => `Профіль перейменовано: «${name}»`,
    changed: (name: string): string => `Профіль змінено: «${name}»`,
    deleted: (name: string): string => `Профіль видалено: «${name}»`,
    notSaved: 'Профіль не збережено: спробуй ще раз',
    notRenamed: workspace.acts.renameFailed,
    notDeleted: 'Профіль не видалено',
    changesNotSaved: 'Зміни не збережено: спробуй ще раз',
    /** The word of the second cfg slider: the strength a profile runs at while the negative prompt is on. */
    cfgWithNegative: 'Сила з негативом',
  },
  field,
  /** The history row of a burst of panel changes (`fields` joined). */
  burstRow: (fields: string): string => `Параметри: ${fields}`,
  /** The history row of an agent's fill: the fields it changed. */
  agentRow: (list: string): string => `Агент: ${list}`,
  /** The same row when more fields went than it names. */
  agentRowMore: (arg: { list: string; more: number }): string =>
    `Агент: ${arg.list} і ще ${String(arg.more)}`,
  /** The reference chips' captions. */
  chip: {
    frame: common.frame,
    asset: workspace.look.icons.image,
    reference: 'Референс',
    base: 'База',
    // Chip of a numbered picture in the prompt text: Img 1, Img 2 (a reference slot).
    image: (n: number): string => `Зобр. ${String(n)}`,
  },
  /** The helper (assistant) model: what a toast says about it. */
  helper: {
    busy: 'Асистент зайнятий',
    unreachable: 'Асистент не відповідає',
    noModel: 'Немає моделі асистента',
    failed: 'Модель не запустилася',
    noEngine: common.noLlamaCpp,
    notLoaded: memory.view.helperNotLoaded,
    cancelled: 'Запит до асистента знято',
    nothingWritten: 'Напиши, що намалювати',
  },
  /** The words of a refusal by the studio's code. */
  refusal: {
    rangeOutside: 'Значення поза межами моделі',
    modelCannot: 'Модель цього не вміє',
    engineFailed: 'Збій рушія: спробуй ще раз',
  },
  generateFailed: 'Не вдалося згенерувати: спробуй ще раз',
  installFailed: 'Не вдалося встановити',
  frameNotRead: 'Не вдалося прочитати кадр',
  /** «Промт із зображення» (the assistant describes a frame). */
  /** The word after a profile's name in the name of its copy: «Банер копія». */
  copySuffix: 'копія',
  /** «Змінити» on detail areas: the assistant writes each area's own prompt from its crop before the pass is sent. */
  detailWrite: {
    /** The toast when the pass goes without them; `why` is the cause in a few words. */
    without: (why: string): string => `${why}. Ділянки піднімуться з промтом кадру`,
    failed: 'Опис ділянок не вдався',
  },
  /** A press with remove or fix areas whose route asks the assistant to write their prompts. */
  areaWrite: {
    /** The toast when the press goes with the ready texts; `why` is the cause in a few words. */
    without: (why: string): string => `${why}. Ділянки підуть із готовим текстом`,
    failed: 'Опис ділянок не вдався',
  },
  describe: {
    done: 'Промт із зображення у полі',
    frameNotFound: 'Кадр не знайдено',
    noVision: 'Модель не бачить зображень',
    badAnswer: 'Відповідь асистента не вдалося прочитати',
    failed: 'Промт із зображення не вдався',
    textChanged: 'Текст змінено, не застосовано',
  },
  /** The studio's line after the helper's own note: how many of the call's pictures it saw, or that it cannot see. */
  helperNote: {
    seen: (seen: number, given: number): string =>
      seen === given
        ? `Бачив зображень: ${String(seen)}.`
        : `Бачив зображень: ${String(seen)} з ${String(given)}.`,
    blind: 'Помічник без зору: промт лише за описом.',
  },
  promptTaken: 'Промт кадру у полі',
  promptNotRead: 'Промт не прочитано',
  /** The references zone and its refusals. */
  refs: {
    takesNone: 'Ця модель не бере референсів',
    needsPicture: 'Ця модель потребує зображення',
    full: 'Модель більше не бере',
    alreadyThere: 'Вже в референсах',
    notTaken: 'Модель не бере цей вхід',
    nothingAdded: 'Нічого не додано',
    alreadyIn: (label: string): string => `${label} вже в референсах`,
    added: (n: number): string => `${String(n)} ${plural.frame(n)} у референси`,
    // Message name for a reference set; shows the count of references (n).
    lost: (n: number): string => `Референси (${String(n)})`,
  },
  /** The question of an act past the request's own limit. */
  matrixQuestion: (n: number): string => `Буде ${String(n)} ${plural.frame(n)}. Запустити?`,
  save: frameActions.verbKeep,
  /** The profile menu's last row «Рекомендовані налаштування LoRA»: its toasts. */
  loraRecommended: {
    /** The toast after the act: `what` lists what it set (the names below). */
    applied: (what: string): string => `Застосовано: ${what}`,
    /** The chosen LoRAs state nothing to set. */
    none: 'LoRA не містить рекомендованих налаштувань',
    /** Several LoRAs state different values for a setting: it is left alone (`what` lists the settings). */
    disagree: (what: string): string => `Рекомендації LoRA розходяться: ${what}`,
    /** The studio could not say what a LoRA recommends. */
    notRead: 'Не вдалося прочитати рекомендації LoRA',
    /** What the act sets, as its toast names it. */
    fields: {
      strength: 'вага',
      steps: field.steps,
      cfg: promptStrength,
      sampler: field.sampler,
      scheduler: field.scheduler,
      longSide: field.size,
      words: 'тригери',
    },
  },
  /** «Той самий кадр на іншій моделі»: the toast after the ask went, and why the list of models stands a model disabled. */
  otherModel: {
    /** The toast after the ask went: `what` lists the fields the new model did not take. */
    notCarried: (what: string): string => `Не перенесено: ${what}`,
    /** The picked model is not among the installed ones any more. */
    gone: 'Моделі немає серед встановлених',
    /** What a request may lose on its way to another model, by field (named in the toast). */
    dropped: {
      profile: field.profile,
      steps: field.steps,
      cfg: promptStrength,
      sampler: field.sampler,
      scheduler: field.scheduler,
      params: field.modelParams,
      loras: common.lora,
      negative: field.negative,
      transparent: field.transparent,
      strength: 'сила основи',
      size: field.size,
    },
    /** Why a model cannot take the frame's pictures, by what it has no place for: `meta` is the row's short reason, `line` the whole one. */
    cannot: {
      refs: { meta: 'Без референсів', line: 'Модель не бере стільки референсів' },
      init: { meta: 'Без основи', line: 'Модель не бере основу для правки' },
      mask: { meta: 'Без маски', line: 'Модель не бере маску' },
      image: { meta: 'Без цього входу', line: 'Модель не бере цей вхід зображення' },
      prompt: { meta: 'Потрібен промт', line: 'Модель потребує промту' },
      mode: { meta: 'Немає режиму', line: 'У моделі немає режиму для цих зображень' },
    },
  },
};
