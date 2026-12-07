import { HELPER_KINDS } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';

import type { HelperKind } from '@onart/contracts';
import type { IconName, MenuEntry } from '../../shared/ui/index.ts';

/** The id of the settings section that holds every catalog of local models. */
export const LOCAL_SECTION = 'local-models';

/** The id of the settings section of the servers' models. */
export const CLOUD_SECTION = 'cloud';

/** The kinds of local model, in the order the type select lists them; the last four are the helper models' kinds (contracts' `HelperKind`). */
const LOCAL_TYPES = [
  'models',
  'llm',
  'loras',
  'upscaler',
  'restorer',
  'cutout',
  'preview-decoder',
] as const;

/** One kind of local model: what the «Локальні моделі» select chooses. */
export type LocalType = (typeof LOCAL_TYPES)[number];

/** The helper models' kinds among the types. */
export type HelperType = Extract<LocalType, HelperKind>;

/** The word of each type, in the select and wherever a type is named. */
const LOCAL_TYPE_WORDS: Readonly<Record<LocalType, string>> = {
  get models() {
    return w().common.sectionImageModels;
  },
  get loras() {
    return w().common.lora;
  },
  get llm() {
    return w().common.sectionAssistant;
  },
  get upscaler() {
    return w().common.upscale;
  },
  get restorer() {
    return w().common.restorer;
  },
  get cutout() {
    return w().common.cutout;
  },
  get 'preview-decoder'() {
    return w().common.previewDecoders;
  },
};

/** The icon of each type's row in the select. */
const LOCAL_TYPE_ICONS: Readonly<Record<LocalType, IconName>> = {
  models: 'models',
  loras: 'lora',
  llm: 'llm',
  upscaler: 'upscale',
  restorer: 'clean',
  cutout: 'cutout',
  'preview-decoder': 'preview-decoder',
};

/** The select's rows: the image and the language models, then a separator and the additional models: the LoRAs and the four helper kinds. */
export const LOCAL_TYPE_ENTRIES: readonly MenuEntry[] = [
  ...(['models', 'llm'] as const).map((type) => entry(type)),
  'sep',
  ...(['loras', 'upscaler', 'restorer', 'cutout', 'preview-decoder'] as const).map((type) =>
    entry(type),
  ),
];

function entry(type: LocalType): MenuEntry {
  return {
    value: type,
    get label() {
      return LOCAL_TYPE_WORDS[type];
    },
    icon: LOCAL_TYPE_ICONS[type],
  };
}

/** Whether `value` is one of the types. */
export const isLocalType = (value: string): value is LocalType =>
  (LOCAL_TYPES as readonly string[]).includes(value);

/** Whether `type` is one of the helper models' kinds. */
export const isHelperType = (type: LocalType): type is HelperType =>
  (HELPER_KINDS as readonly string[]).includes(type);

/** What an id of the settings list stands for now: the section it opens and, for «Локальні моделі», the type it opens at (`helpers`: the helper kind shown last). */
export interface SectionTarget {
  section: string;
  type?: LocalType | 'helpers';
}

/**
 * The old ids of the four catalog sections (`models`, `loras`, `llm`, `helpers`) and the type ids themselves open «Локальні моделі» at that type; every other id opens itself. The one place a door
 * (`?settings=`, `onart window show`, a toast's button, the panel's «Знайти…») learns where an id leads.
 */
export function sectionTarget(id: string): SectionTarget {
  if (id === 'helpers') {
    return { section: LOCAL_SECTION, type: 'helpers' };
  }
  return isLocalType(id) ? { section: LOCAL_SECTION, type: id } : { section: id };
}
