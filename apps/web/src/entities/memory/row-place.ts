import { canUnload } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { noRoomReason } from './memory-fit.ts';

import type { MemoryPart, MemoryPlacement } from '@onart/contracts';
import type { IconName } from '../../shared/ui/index.ts';

const words = () => w().web.entities.memory;

// The two buttons of a model row: the first picks where the part is meant to live («Авто», VRAM or RAM, the part's
// own setting, independent of the group's switch), the second puts it into memory or takes it out.

/** The names of the three places, wherever a place is said (the row, the settings' chips and the segmented). */
export const PLACE_WORDS: Readonly<Record<MemoryPlacement, string>> = {
  get auto() {
    return w().web.entities.memory.place.auto;
  },
  vram: 'VRAM',
  ram: 'RAM',
};

/** The glyphs of the three places: the studio's choice for «Авто», the video card for VRAM, the memory module for RAM; the ones the top bar and the window's halves draw. */
export const PLACE_ICONS: Readonly<Record<MemoryPlacement, IconName>> = {
  auto: 'memory-auto',
  vram: 'gpu',
  ram: 'memory-stick',
};

/** The processor's name and glyph: where a part computes on it, wherever that is said. */
const processor = () =>
  ({ word: words().place.processor, icon: 'cpu' }) as const satisfies {
    word: string;
    icon: IconName;
  };

/**
 * Where a settings chip's part is meant to load or runs: the three places, `cpu` for a text encoder that computes on the
 * processor while it sits in RAM, and `partial` for the assistant with some of its layers on the card (the number is the
 * model's own setting, `llm.local.models.<id>.gpuLayers`).
 */
export type ChipPlace = MemoryPlacement | 'cpu' | 'partial';

/**
 * What a chip's choice says: `memory` is where the part rests («Авто», «VRAM», «RAM», and «Процесор» for an encoder computing there), `run` is where
 * it runs («Авто», «Відеокарта», «Процесор»: the assistant, whose RAM is the processor).
 */
export type ChipSaying = 'memory' | 'run';

/** «Частково»: some of the layers on the card; the sliders' glyph, as the slider that sets the number is beside the row. */
const partial = () =>
  ({ word: words().view.partial, icon: 'tune' }) as const satisfies {
    word: string;
    icon: IconName;
  };

/** The word and the glyph of each place of a chip, by what the chip says. */
const chipFaces = (): Readonly<
  Record<ChipSaying, Readonly<Record<ChipPlace, { word: string; icon: IconName }>>>
> => ({
  memory: {
    auto: { word: PLACE_WORDS.auto, icon: PLACE_ICONS.auto },
    vram: { word: PLACE_WORDS.vram, icon: PLACE_ICONS.vram },
    ram: { word: PLACE_WORDS.ram, icon: PLACE_ICONS.ram },
    cpu: processor(),
    partial: partial(),
  },
  run: {
    auto: { word: PLACE_WORDS.auto, icon: PLACE_ICONS.auto },
    vram: { word: words().place.gpu, icon: PLACE_ICONS.vram },
    ram: processor(),
    cpu: processor(),
    partial: partial(),
  },
});

/** The word of a chip's place. */
export const chipWord = (place: ChipPlace, saying: ChipSaying): string =>
  chipFaces()[saying][place].word;

/** The glyph of a chip's place. */
export const chipIcon = (place: ChipPlace, saying: ChipSaying): IconName =>
  chipFaces()[saying][place].icon;

/** One row of the place menu: a place, in the words of what the row says. */
export interface PlaceOption {
  to: MemoryPlacement;
  label: string;
  icon: IconName;
}

/** The first button of a model row: where the part is meant to live. */
export interface PlaceButton {
  /** The glyph of the chosen place. */
  icon: IconName;
  /** The tooltip: «Місце: Авто». */
  label: string;
  /** The chosen place (the menu's row on the fill). */
  chosen: MemoryPlacement;
  /** The three places. */
  options: PlaceOption[];
  /** Why the button cannot work now (a part that computes on the processor, a load on its way); null when it can. */
  disabled: string | null;
}

/** The second button of a model row: the load of a part that is out, the unload of one that is held, or the stop of a load on its way. */
export interface MemoryButton {
  act: 'load' | 'unload' | 'cancel';
  icon: IconName;
  /** The act's word, the tooltip. */
  label: string;
  /** The reason the act cannot run now (a job holds the part, the memory is too short); null when it can. */
  disabled: string | null;
  /** The button shows at rest, bare (the unload of a held part, the stop of a load); the rest show with the row's hover. */
  rest: boolean;
}

/** A stale helper's restart: it comes before the two buttons, only while the helper is stale. */
export interface RestartButton {
  label: string;
  /** The reason it cannot run now (a call holds the helper); null when it can. */
  disabled: string | null;
}

/** A row's trailing buttons: the place, the memory act and, on a stale helper, the restart; each null when the state offers none. */
export interface RowAction {
  place: PlaceButton | null;
  memory: MemoryButton | null;
  restart: RestartButton | null;
}

/** A row with no button: the slots stay empty. */
export const NO_ACTION: RowAction = { place: null, memory: null, restart: null };

/**
 * Where a part in memory sits now, the one rule every view reads (the row's icon, its words, the top bar's lights): RAM when it
 * runs on the CPU or is held in RAM (`place`, where it is, not the `placement` it is meant for), `split` when it is held in
 * parts, else VRAM.
 */
export function placeNow(part: MemoryPart): 'ram' | 'vram' | 'split' {
  if (part.device === 'cpu' || part.place === 'ram') {
    return 'ram';
  }
  return part.place === 'split' ? 'split' : 'vram';
}

/** A part that is not in memory: absent (a parked helper too), or a load of it failed (a retry is due). */
export const isOut = (part: MemoryPart): boolean =>
  part.state === 'absent' || part.state === 'failed';

/** The places a place button offers, in the menu's order. */
const PLACES: readonly MemoryPlacement[] = ['auto', 'vram', 'ram'];

/**
 * The place button of a part: its glyph and tooltip say the chosen place («Авто» may split a part between the two memories, a
 * fixed place never does), its menu the three places in the words of what the row says (the assistant's «Відеокарта» and «Процесор»).
 * `disabled` refuses it (a load on its way). A part that computes only on the processor has no place to choose: the row has no place button (see
 * {@link actionOf}).
 */
function placeButtonOf(part: MemoryPart, disabled: string | null): PlaceButton {
  const saying: ChipSaying = part.role === 'llm' ? 'run' : 'memory';
  return {
    icon: chipIcon(part.where, saying),
    label: words().place.is(chipWord(part.where, saying)),
    chosen: part.where,
    options: PLACES.map((to) => ({
      to,
      label: chipWord(to, saying),
      icon: chipIcon(to, saying),
    })),
    disabled,
  };
}

/** Why a part cannot be unloaded now, or null: the job or the helper's call that holds it. */
export function unloadReason(part: MemoryPart): string | null {
  return canUnload(part).ok
    ? null
    : part.use?.kind === 'llm'
      ? words().place.assistantWrites
      : words().place.jobRuns;
}

/**
 * The memory button of a part by its state: «У памʼять» while it is out (a parked helper and a failed load too; refused with `off`, else with
 * the room's verdict for the place it goes to), «З памʼяті» while it is held (refused with the reason a job or a call holds it), × while its
 * load is on the lane. A part on its way out of memory has none.
 */
function memoryButtonOf(part: MemoryPart, off: string | null): MemoryButton | null {
  switch (part.state) {
    case 'waiting':
    case 'loading':
      return { act: 'cancel', icon: 'close', label: w().common.stop, disabled: null, rest: true };
    case 'loaded':
      return {
        act: 'unload',
        icon: 'upload',
        label: w().common.fromMemory,
        disabled: unloadReason(part),
        rest: true,
      };
    case 'absent':
    case 'failed':
      return {
        act: 'load',
        icon: 'download',
        label: w().common.toMemory,
        disabled: off ?? noRoomReason(part),
        rest: false,
      };
    default:
      return null;
  }
}

/**
 * The row's two buttons: the place button, then the memory button; a stale helper adds its restart before them. A pick of a
 * place stores it for the part and moves a held one there now; a part out of memory loads nothing from it (the memory button does). A part on
 * its way in keeps the place button refused. `off` refuses the load (RAM is short for the part).
 */
export function actionOf(part: MemoryPart, off: string | null = null): RowAction {
  const memory = memoryButtonOf(part, off);
  if (memory === null) {
    return NO_ACTION;
  }
  const onItsWay = memory.act === 'cancel' ? words().place.loadingNow : null;
  return {
    place: part.device === 'cpu' ? null : placeButtonOf(part, onItsWay),
    memory,
    restart:
      part.stale && part.state === 'loaded'
        ? { label: words().place.restart, disabled: unloadReason(part) }
        : null,
  };
}
