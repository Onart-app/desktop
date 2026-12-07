import { w } from '../../../shared/i18n/index.ts';
import { MEMORY_CAP_STEP_MB, RAM_CAP_FLOOR_MB, VRAM_CAP_FLOOR_MB } from '@onart/contracts';

import { formatGb } from '../../../shared/lib/index.ts';

const t = () => w().web.widgets.cSettingsMemory;

/** Which memory a ceiling is of. */
export type CapKind = 'ram' | 'vram';

/** What each ceiling slider is called, its setting key and the least it takes, in MB. */
export const CAP_CELLS = {
  ram: {
    get label(): string {
      return t().caps.ram;
    },
    key: 'ramCapMb',
    floorMb: RAM_CAP_FLOOR_MB,
  },
  vram: {
    get label(): string {
      return t().caps.vram;
    },
    key: 'vramCapMb',
    floorMb: VRAM_CAP_FLOOR_MB,
  },
} as const satisfies Record<
  CapKind,
  { label: string; key: 'ramCapMb' | 'vramCapMb'; floorMb: number }
>;

const MB_PER_GB = 1024;

/** The most a ceiling slider reaches, in MB: the PC's whole amount, down to a whole step (the setting's own scale). */
export const capMaxMb = (totalMb: number): number =>
  Math.floor(totalMb / MEMORY_CAP_STEP_MB) * MEMORY_CAP_STEP_MB;

/** Whether the PC has the room for a slider at all: its whole amount reaches the least a ceiling takes. */
export const capDrawn = (kind: CapKind, totalMb: number | null): totalMb is number =>
  totalMb !== null && capMaxMb(totalMb) >= CAP_CELLS[kind].floorMb;

/** The slider's value, in GB: the ceiling (kept inside the slider's range), the whole amount while none is set. */
export const capGb = (kind: CapKind, capMb: number | null, totalMb: number): number => {
  const maxMb = capMaxMb(totalMb);
  return capMb === null
    ? maxMb / MB_PER_GB
    : Math.min(maxMb, Math.max(CAP_CELLS[kind].floorMb, capMb)) / MB_PER_GB;
};

/**
 * The setting a slider value means: the nearest 128 MB step inside the range, and `null` (the PC's whole amount, the default) at the
 * slider's end, so a ceiling never stands at a figure the PC does not have.
 */
export const capOfGb = (kind: CapKind, gb: number, totalMb: number): number | null => {
  const steps = Math.round((gb * MB_PER_GB) / MEMORY_CAP_STEP_MB);
  const mb = Math.max(CAP_CELLS[kind].floorMb, steps * MEMORY_CAP_STEP_MB);
  return mb >= capMaxMb(totalMb) ? null : mb;
};

/** A ceiling as a read-only row says it: its size, «48GB», or the whole amount's. */
export const capWord = (capMb: number | null, totalMb: number): string =>
  formatGb((capMb ?? capMaxMb(totalMb)) * 1024 ** 2);
