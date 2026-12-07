import { MemoryIdleMinutesSchema } from '@onart/contracts';

import {
  chipIcon,
  chipWord,
  iconOfRole,
  PLACE_WORDS,
  shownName,
} from '../../entities/memory/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { formatMinutes } from '../../shared/lib/index.ts';

import type {
  MemoryPart,
  MemoryPartKey,
  MemoryPlacement,
  MemorySettings,
  ModelId,
} from '@onart/contracts';
import type { ChipPlace, ChipSaying } from '../../entities/memory/index.ts';
import type { IconName, MenuEntry } from '../../shared/ui/index.ts';

/** One of the three types of model the auto-load switches govern. */
export type AutoType = keyof MemorySettings['autoLoad'];

const t = () => w().web.widgets.cSettingsMemory;

/**
 * The three switches in the memory window's order: each says what it switches, and only whether (where the parts load is the
 * places' row), and which models it means.
 */
export const autoRows = (): readonly { type: AutoType; title: string; description: string }[] =>
  (['diffusion', 'llm', 'aux'] as const).map((type) => ({
    type,
    title: t().autoTitle[type],
    description: t().autoDescription[type],
  }));

/** The two idle cells: the minutes from VRAM to RAM, and from memory altogether. */
export const IDLE_CELLS = {
  get toRam(): string {
    return t().idle.toRam;
  },
  get out(): string {
    return t().idle.out;
  },
};

/** The ends of the idle time a cell takes, in minutes. */
export interface IdleRange {
  min: number;
  max: number;
}

/** The contract's own range of one idle time, read from its schema so the cell holds no second copy. */
const IDLE_BOUNDS = MemoryIdleMinutesSchema.unwrap();
const WHOLE_RANGE: IdleRange = {
  min: IDLE_BOUNDS.minValue ?? 1,
  max: IDLE_BOUNDS.maxValue ?? 1440,
};

/** The minutes an idle slider rests on; «Ніколи» is the last step after them. Any whole number in the range may be typed besides. */
const IDLE_STOPS: readonly number[] = [1, 5, 10, 15, 30, 60];

/** The slider's value for «Ніколи» (the setting's `null`): one past the longest time, so it is the last step. */
export const NEVER_STEP = WHOLE_RANGE.max + 1;

/** The longest time a typed number may reach on the slider. */
export const IDLE_LIMIT = WHOLE_RANGE.max;

/** The idle times the settings hold while the key is unset, which a reset on the slider restores. */
export const IDLE_DEFAULTS = { toRam: 10, out: 30 } as const;

/** The word of the last step. */
export const NEVER_WORDS: Readonly<Record<number, string>> = {
  get [NEVER_STEP](): string {
    return t().never;
  },
};

/**
 * The range a cell takes while the other cell holds `other` (the server refuses an out time before the RAM time): «У RAM» up to the
 * «Вивантажити» time, «Вивантажити» from the «У RAM» time; a `null` side never conflicts.
 */
export function idleRange(cell: 'toRam' | 'out', other: number | null): IdleRange {
  if (other === null) {
    return WHOLE_RANGE;
  }
  return cell === 'toRam' ? { ...WHOLE_RANGE, max: other } : { ...WHOLE_RANGE, min: other };
}

/**
 * The steps of both idle sliders: {@link IDLE_STOPS}, then «Ніколи» ({@link NEVER_STEP}). The scale is the same for both and never
 * changes with the other cell's time (a slider's fill goes by the step's index), which only bounds what may be picked (`idleRange`).
 */
export const IDLE_STEPS: readonly number[] = [...IDLE_STOPS, NEVER_STEP];

/** An idle time as the slider's value: «Ніколи» is its last step. */
export const stepOfMinutes = (minutes: number | null): number => minutes ?? NEVER_STEP;

/** The idle time of a slider's value: the last step is «Ніколи» (`null`), any other is whole minutes put into `range`. */
export function minutesOfStep(step: number, range: IdleRange): number | null {
  return step >= NEVER_STEP ? null : Math.min(Math.max(Math.round(step), range.min), range.max);
}

/** The words of the phone's fact for an idle time. */
export const idleWord = (minutes: number | null): string =>
  minutes === null ? t().never : formatMinutes(minutes);

/** The segmented's value when the parts of the groups are kept in different places: no choice is lit. */
export const MIXED = 'mixed';

/** The segmented's choices: the place of every part at once. */
export const PLACE_OPTIONS: readonly { value: MemoryPlacement; label: string }[] = (
  ['auto', 'vram', 'ram'] as const
).map((value) => ({
  value,
  // read when asked: a plain property would freeze the first language
  get label() {
    return PLACE_WORDS[value];
  },
}));

/** What a text encoder's places mean, said by what computes: the menu's meta. */
const encoderMeaning = (place: 'auto' | 'vram' | 'ram' | 'cpu'): string => t().encoder[place];

/** The places every chip offers, in the menu's order; «Процесор» is added for a text encoder that may compute there, «Частково» for the assistant whose layer count is known. */
const CHIP_PLACES: readonly ChipPlace[] = ['auto', 'vram', 'ram'];

/** The assistant's layers: the model, how many layers its header counts, and how many «Частково» puts on the card now (none: it is not picked). */
export interface HelperLayers {
  readonly model: ModelId;
  readonly count: number;
  readonly set: number | undefined;
}

/** One part of a group as the place row draws it. */
export interface PlaceChip {
  key: MemoryPartKey;
  /** The key its place is kept under (`placeKeyOf`); a chip of a model with two files reads the first part's. */
  placeKey: MemoryPartKey;
  /** The keys a pick writes the place under: every part of the chip's model and role (`placeKeyOf` of each). */
  placeKeys: MemoryPartKey[];
  /** The part's name, as the window's row says it. */
  name: string;
  /** The role's icon. */
  icon: IconName;
  /** Where the part is meant to load or runs. */
  place: ChipPlace;
  /** What the chip's words say: where the part rests (Авто, VRAM, RAM), or where it runs (the assistant: «Відеокарта», «Процесор»). */
  saying: ChipSaying;
  /** The menu's rows: «Авто» and the two places, and «Процесор» for a text encoder that may compute there. */
  entries: MenuEntry[];
  /** The assistant's layers, on its chip while the model's header gives a count: «Частково» is offered and its pick writes the number. */
  layers?: HelperLayers;
  /** A text encoder's model, whose `devices.textEncoder` entry the processor place writes; absent on any other part. */
  encoderOf?: ModelId;
  /** The chip's tooltip: the part's name and where it will load. */
  tip: string;
}

/** The place row of a group: the place its chips share and one chip per part whose place can change. */
export interface PlaceRow {
  value: MemoryPlacement | typeof MIXED;
  chips: PlaceChip[];
}

/** The menu of a chip: each place in the words of what the chip says; a text encoder's rows also say what computes. */
function entriesOf(part: MemoryPart, saying: ChipSaying): MenuEntry[] {
  const encoder = mayUseProcessor(part);
  const places = encoder ? [...CHIP_PLACES, 'cpu' as const] : CHIP_PLACES;
  return places.map((place) => ({
    value: place,
    label: chipWord(place, saying),
    icon: chipIcon(place, saying),
    ...(encoder ? { meta: encoderMeaning(place as 'auto' | 'vram' | 'ram' | 'cpu') } : {}),
  }));
}

/** A part that may compute on the processor: a text encoder whose variant in use has the manifest's `cpu` mark. */
export const mayUseProcessor = (part: MemoryPart): boolean =>
  part.role === 'textEncoder' && part.cpuAllowed;

/** The key a part's place is kept under: an encoder's on the video card, since its key changes on the processor. */
export const placeKeyOf = (part: MemoryPart): MemoryPartKey => part.gpuKey ?? part.key;

/** The tooltip of a chip: the part's name and where it will load; «Авто» says what the studio does. */
function chipTip(name: string, place: ChipPlace, saying: ChipSaying): string {
  if (place === 'partial') {
    return t().tip.partial(name);
  }
  return place === 'auto' ? t().tip.auto(name) : t().tip.loadsInto(name, chipWord(place, saying));
}

/**
 * The place every one of `chips` shares (an encoder on the processor sits in RAM), {@link MIXED} while they differ, undefined with no
 * chip.
 */
export function sharedPlace(
  chips: readonly PlaceChip[],
): MemoryPlacement | typeof MIXED | undefined {
  const places = new Set(chips.map((chip) => (chip.place === 'cpu' ? 'ram' : chip.place)));
  const [only] = [...places];
  // «Частково» is no place the segmented can light: a chip on it makes the row mixed
  return places.size === 0
    ? undefined
    : places.size === 1 && only !== undefined && only !== 'partial'
      ? only
      : MIXED;
}

/**
 * The place row of a group: one chip per part whose place can change (`placeOf` says where each is meant to load); a part
 * that computes only on the CPU (the cut-out) has no place to choose and no chip, except a text encoder that may compute there. The
 * assistant's chip says where it runs, «Відеокарта» | «Процесор»; a text encoder that may use the processor has «Процесор» too. Every chip
 * offers «Авто». The row's value: the place every part shares, «Різне» when they differ, the group's own place with no chip. A group with
 * no chip has no row (the view draws none). A chip writes its place under its part's own key; the parts of one model and role are one chip, whose
 * caller widens `placeKeys` to every key of them.
 */
export function placeRowOf(
  parts: readonly MemoryPart[],
  names: ReadonlyMap<MemoryPartKey, string>,
  placeOf: (part: MemoryPart) => ChipPlace,
  groupWhere: MemoryPlacement,
): PlaceRow {
  const chips = parts
    .filter((part) => part.device !== 'cpu' || mayUseProcessor(part))
    .map<PlaceChip>((part) => {
      const place = placeOf(part);
      const name = names.get(part.key) ?? shownName(part);
      const saying: ChipSaying = part.role === 'llm' ? 'run' : 'memory';
      const [model] = part.models;
      return {
        key: part.key,
        placeKey: placeKeyOf(part),
        placeKeys: [placeKeyOf(part)],
        name,
        icon: iconOfRole(part.role),
        place,
        saying,
        entries: entriesOf(part, saying),
        ...(mayUseProcessor(part) && model !== undefined ? { encoderOf: model } : {}),
        tip: chipTip(name, place, saying),
      };
    });
  return { value: sharedPlace(chips) ?? groupWhere, chips };
}

/**
 * The assistant's chip of a row with «Частково» (`layers`, while the model's header gives a layer count): the row's menu gets the fourth place and
 * the chip carries the number the pick writes. Another chip stays as it is.
 */
export function withLayers(row: PlaceRow, layers: HelperLayers | undefined): PlaceRow {
  if (layers === undefined || layers.count <= 0) {
    return row;
  }
  return {
    ...row,
    chips: row.chips.map((chip) =>
      chip.saying === 'run'
        ? {
            ...chip,
            layers,
            entries: [
              ...chip.entries,
              {
                value: 'partial',
                label: chipWord('partial', chip.saying),
                icon: chipIcon('partial', chip.saying),
              },
            ],
          }
        : chip,
    ),
  };
}

/** The journal's line of a change of an idle time: the cell's name and the time (or «ніколи»). */
export const idleAct = (cell: 'toRam' | 'out', minutes: number | null): string =>
  t().actValue(IDLE_CELLS[cell], minutes === null ? t().neverInAct : formatMinutes(minutes));
