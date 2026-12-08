import { fractionPercent } from '../../shared/lib/index.ts';

/** Megabytes in a gigabyte, as the memory is counted. */
export const MB_PER_GB = 1024;

/** A memory's whole size in GB, rounded: the total the pill, the sheet and the window all write. */
export const wholeGbOf = (totalMb: number): number => Math.round(totalMb / MB_PER_GB);

/** What one memory (the PC's RAM or the card's VRAM) holds, worked out once for the bar, the ring and the rows. */
export interface MemoryShare {
  /** The memory in use, in MB: the total less the free, never below zero. */
  usedMb: number;
  /** Of it, what the studio holds. */
  oursMb: number;
  /** Of it, what the other programs hold. */
  othersMb: number;
  /** The memory in use, in whole percent of the total, from 0 to 100. */
  usedPercent: number;
  /** The studio's part, in whole percent of the total. */
  oursPercent: number;
  /** The other programs' part: the used percent less the studio's, so the two parts always add up to the bar. */
  othersPercent: number;
}

/**
 * The share of a memory in use and who holds it, from what the studio reports (`totalMb`, `freeMb`) and what the studio's own
 * processes hold (`onartMb`, 0 when it is not told). The one place that subtracts the free memory and rounds the share: the phone's bar
 * and the PC's ring read the same percent. Null for a memory that cannot be read (no total).
 */
export function memoryShare(
  memory: { totalMb: number; freeMb: number },
  onartMb = 0,
): MemoryShare | null {
  const { totalMb } = memory;
  if (totalMb <= 0) {
    return null;
  }
  const usedMb = Math.max(0, totalMb - memory.freeMb);
  const oursMb = Math.min(onartMb, usedMb);
  const usedPercent = fractionPercent(usedMb / totalMb);
  const oursPercent = Math.min(usedPercent, fractionPercent(oursMb / totalMb));
  return {
    usedMb,
    oursMb,
    othersMb: usedMb - oursMb,
    usedPercent,
    oursPercent,
    othersPercent: usedPercent - oursPercent,
  };
}
