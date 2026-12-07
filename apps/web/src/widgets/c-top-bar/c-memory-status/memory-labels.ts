import { f } from '../../../shared/i18n/index.ts';
import { GB_UNIT } from '../../../shared/lib/index.ts';

const MB_PER_GB = 1024;

/** Gigabytes with one digit in the language's separator: «6,1», «6.1». */
const gigabytes = (mb: number): string => f().fixed(mb / MB_PER_GB, 1);

/** A memory in the pill and the dropdown: the figure that moves and the whole-GB total. */
export interface MemoryFigures {
  /** The used memory in GB with one digit in the language's separator: «41,2». */
  used: string;
  /** The total in whole GB: `64`. */
  total: string;
}

/**
 * The GPU's or the PC's memory as the memory pill draws it (the VRAM and the RAM share this): the used figure and the
 * total are separate so the dropdown can add the total. A used figure
 * below zero (free above the total) reads as 0,0.
 */
export function memoryFigures(usedMb: number, totalMb: number): MemoryFigures {
  return { used: gigabytes(Math.max(0, usedMb)), total: String(Math.round(totalMb / MB_PER_GB)) };
}

/** The figures of a memory read as the studio reports it (`totalMb`, `freeMb`): the used part is the total minus the free. */
export function memoryFiguresOf(memory: { totalMb: number; freeMb: number }): MemoryFigures {
  return memoryFigures(memory.totalMb - memory.freeMb, memory.totalMb);
}

/** A load for the dropdown's big figure: whole percent as digits (`23`), or null when the studio cannot read it (the ring's tooltip says «немає даних»). */
export function loadFigure(percent: number | null | undefined): string | null {
  return typeof percent === 'number' ? String(Math.round(percent)) : null;
}

/** The share of a memory in use, in whole percent (the phone's memory widget draws it as a bar); null when the memory cannot be read. */
export function usedPercent(
  memory: { totalMb: number; freeMb: number } | null | undefined,
): number | null {
  if (memory === null || memory === undefined || memory.totalMb <= 0) {
    return null;
  }
  return Math.min(
    100,
    Math.max(0, Math.round(((memory.totalMb - memory.freeMb) / memory.totalMb) * 100)),
  );
}

/** A memory's figures as one line (a tooltip, the phone's sheet): «20,3 / 64GB». */
export const memoryPairText = (figures: MemoryFigures): string =>
  `${figures.used} / ${figures.total}${GB_UNIT}`;
