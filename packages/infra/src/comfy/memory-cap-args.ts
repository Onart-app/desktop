/**
 * The ComfyUI flags that keep the engine within the studio's memory ceilings (`memory.vramCapMb`, `memory.ramCapMb`): the
 * VRAM the ceiling leaves out is reserved (`--reserve-vram`, in GB) and the RAM cache is evicted once the PC's free RAM falls under
 * what the ceiling leaves out (`--cache-ram`, a headroom in GB). Pure.
 */

const MB_PER_GB = 1024;

/** The engine's own default of the active-cache headroom (`main.py`: 10 % of the RAM, between 2 and 10 GB): a ceiling never lowers it. */
const defaultActiveHeadroomGb = (totalRamMb: number): number =>
  Math.min(10, Math.max(2, (totalRamMb * 0.1) / MB_PER_GB));

/**
 * The engine's own default VRAM reserve (`model_management.py`: 600 MB on Windows, 100 MB more on a card above 15 GB; 400 MB elsewhere):
 * the flag replaces it, so a ceiling just under the card never reserves less.
 */
const defaultReserveMb = (totalVramMb: number, platform: NodeJS.Platform): number =>
  platform === 'win32' ? 600 + (totalVramMb > 15 * MB_PER_GB ? 100 : 0) : 400;

/** A size in GB as the flag's number: at most two decimals, no trailing zeros. */
const gb = (mb: number): string => String(Number((mb / MB_PER_GB).toFixed(2)));

/** A memory: its ceiling and the PC's whole amount, both in MB; `null` when there is no ceiling, or the amount is unknown. */
interface CapPair {
  readonly capMb: number | null;
  readonly totalMb: number | null;
}

/** The MB a ceiling leaves out of the PC's memory, or `undefined` when there is none (no ceiling, an unknown total, a ceiling at or above it). */
const leftOutMb = ({ capMb, totalMb }: CapPair): number | undefined =>
  capMb === null || totalMb === null || capMb >= totalMb ? undefined : totalMb - capMb;

/**
 * The start flags for the ceilings: `--reserve-vram` for what the VRAM ceiling leaves out of the card, `--cache-ram` with the engine's
 * active headroom raised to what the RAM ceiling leaves out. A memory with no ceiling, or one the PC does not exceed, adds none.
 */
export const memoryCapArgs = (
  caps: { readonly ramMb: number | null; readonly vramMb: number | null },
  totals: { readonly ramMb: number | null; readonly vramMb: number | null },
  platform: NodeJS.Platform = process.platform,
): readonly string[] => {
  const vram = leftOutMb({ capMb: caps.vramMb, totalMb: totals.vramMb });
  const ram = leftOutMb({ capMb: caps.ramMb, totalMb: totals.ramMb });
  return [
    ...(vram === undefined || totals.vramMb === null
      ? []
      : ['--reserve-vram', gb(Math.max(vram, defaultReserveMb(totals.vramMb, platform)))]),
    ...(ram === undefined || totals.ramMb === null
      ? []
      : ['--cache-ram', String(Math.max(Number(gb(ram)), defaultActiveHeadroomGb(totals.ramMb)))]),
  ];
};
