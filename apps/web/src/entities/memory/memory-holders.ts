import { w } from '../../shared/i18n/index.ts';
import { memorySize } from './memory-rows.ts';

import type { RoomHolder } from '@onart/contracts';

const words = () => w().web.entities.memory.holders;

/** The first of some processes' names and how many more there are: «chrome.exe, ще 2»; null for none. Repeats are one. */
export function firstAndMore(names: readonly string[]): string | null {
  const [first, ...rest] = [...new Set(names)];
  return first === undefined ? null : rest.length > 0 ? words().andMore(first, rest.length) : first;
}

/**
 * The other programs' line: their figure and, when the status names them, who («Інші програми — 23,7GB: llama-server.exe»).
 * The ring's tooltip says it, and so does the VRAM's text line in the window (a touch screen has no hover).
 */
export function othersLineOf(others: number, holders: readonly RoomHolder[] = []): string {
  const named = firstAndMore(
    holders.flatMap((holder) => (holder.who === 'others' ? holder.names : [])),
  );
  return named === null
    ? words().others(memorySize(others))
    : words().othersNamed(memorySize(others), named);
}

/**
 * The lines of a ring's tooltip: what Onart holds and what the other programs hold. With the VRAM's `holders` (the status names
 * them, as a refused load's room does) the helper is told inside Onart's figure and the programs by name; the RAM's `modelsMb`
 * (what the studio's processes hold on the models' account) is told the same way, «з них моделі — 2,4GB»; the RAM's `noProgramMb`
 * (used memory no program holds in its own set) is told inside the others' figure.
 */
export function ringLinesOf(
  ours: number,
  others: number,
  holders: readonly RoomHolder[] = [],
  { modelsMb = 0, noProgramMb = 0 }: { modelsMb?: number; noProgramMb?: number } = {},
): string[] {
  const llm = holders.find((holder) => holder.who === 'llm' && holder.mb > 0);
  return [
    words().ours(memorySize(ours)),
    ...(llm === undefined ? [] : [words().ofThemLlm(memorySize(llm.mb))]),
    ...(modelsMb > 0 ? [words().ofThemModels(memorySize(modelsMb))] : []),
    othersLineOf(others, holders),
    ...(noProgramMb > 0 ? [words().ofThemNoProgram(memorySize(noProgramMb))] : []),
  ];
}
