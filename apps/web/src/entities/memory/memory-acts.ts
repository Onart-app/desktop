import { w } from '../../shared/i18n/index.ts';
import { showToast, toastEngineMissing } from '../../shared/ui/index.ts';
import { fixedRefusalOf } from './memory-fit.ts';
import { useMemoryWindowStore } from './memory-window.ts';

import type { MemoryActResult, MemoryPartKey, MemoryTarget } from '@onart/contracts';

const words = () => w().web.entities.memory;

/** The words of a refused part, by the studio's code (never its English line): one fact each, no clause after a dash. */
const refusalWords = (): Readonly<Record<MemoryActResult['refused'][number]['code'], string>> => ({
  NO_ROOM: words().noRoom,
  IN_USE: words().acts.busy,
  MODEL_FILES: w().web.shared.lib.engineWords.modelFilesMissing,
  NO_ENGINE: w().web.shared.lib.engineWords.engineMissing,
});

/** What «Зупинити» says when the studio had no queued or running load of the part to stop (`memory.cancel` answered `cancelled: false`). */
export const nothingToCancel = (): string => words().acts.nothingToCancel;

/** What an act says when the studio did not take it (it did not answer, or answered with an error): one plain line. */
export const actFailed = (): string => words().acts.lost;

/** Shows the first of `refused` as a toast (a missing engine's with its way out); nothing when every part was started. */
function toastFirst(refused: MemoryActResult['refused']): void {
  const first = refused[0];
  if (first?.code === 'NO_ENGINE') {
    toastEngineMissing();
  } else if (first !== undefined) {
    // a fixed place that did not hold the part says so in its own words, not the general lack of room
    showToast({ text: fixedRefusalOf(first.room) ?? refusalWords()[first.code] });
  }
}

/**
 * Shows the first refusal of an act as a toast (the file, the engine, the room): the one rule of every door that loads. A lack of room is
 * left out while the memory window is open, where the row says it in its lasting line and offers the way out in its trailing slot (a
 * toast with a button would close the window it was raised from); anywhere else the toast is the only place it is said.
 */
export function toastRefusal(result: MemoryActResult): void {
  const rowSaysRoom = useMemoryWindowStore().open;
  toastFirst(rowSaysRoom ? result.refused.filter((one) => one.code !== 'NO_ROOM') : result.refused);
}

/**
 * Shows the first refusal of an act as a toast except a lack of room, which the caller words itself (the offer toast, whose own line
 * says the room is lacking).
 */
export function toastUnlessRoom(result: MemoryActResult): void {
  toastFirst(result.refused.filter((one) => one.code !== 'NO_ROOM'));
}

/** The targets of a set of part keys, one per part (the window's and the toast's loads name parts, not models). */
export function partTargets(keys: readonly MemoryPartKey[]): MemoryTarget[] {
  return keys.map((key) => ({ part: key }));
}

/** The one word of whether a type loads by itself, where it stands as a fact (another device's settings, the phone's group head). */
export const autoModeWord = (auto: boolean): string =>
  auto ? words().acts.auto : words().acts.manual;

/** What a flip of a group's auto-load switch says: «Генерація зображень: автозавантаження» or «Генерація зображень: без автозавантаження». */
export function autoLoadWord(title: string, on: boolean): string {
  return words().acts.autoLoad(title, on);
}
