import type { MemoryPlace, MemoryPlacement } from '@onart/contracts';

/**
 * The two idle deadlines of the settings: minutes of no use before an engine part steps VRAM → RAM (`toRam`), and
 * before any part leaves memory (`out`). `null` is «Ніколи».
 */
export interface IdleMinutes {
  readonly toRam: number | null;
  readonly out: number | null;
}

/** The step an idle part takes: VRAM → RAM, or out of memory. */
export type IdleStep = 'to-ram' | 'out';

const MINUTE_MS = 60_000;

/**
 * Whether an idle part on the card may step VRAM → RAM: any but one placed `vram`, which stays there and only leaves memory when
 * idle long enough. A part placed `ram` that stands on the card (its place changed while it was held) goes where it is placed.
 */
export const mayStepToRam = (placement: MemoryPlacement | null): boolean => placement !== 'vram';

/**
 * The instant (ms since the epoch) when a part's next idle step falls due, or `undefined` when none does. The LLM has
 * step 2 only: it stays on the GPU until it is idle out of memory.
 */
export const nextIdleAt = (input: {
  readonly lastUseMs: number;
  readonly minutes: IdleMinutes;
  readonly role: 'engine' | 'llm';
  readonly place: MemoryPlace | null;
  readonly placement: MemoryPlacement | null;
}): number | undefined => {
  const due: number[] = [];
  if (input.minutes.out !== null) {
    due.push(input.lastUseMs + input.minutes.out * MINUTE_MS);
  }
  if (
    input.role === 'engine' &&
    input.place === 'vram' &&
    mayStepToRam(input.placement) &&
    input.minutes.toRam !== null
  ) {
    due.push(input.lastUseMs + input.minutes.toRam * MINUTE_MS);
  }
  return due.length === 0 ? undefined : Math.min(...due);
};

/**
 * The step a part takes at `nowMs`, or `undefined` while it is not idle long enough. Step 2 (out) wins over step 1.
 * A part in use or needed by a waiting job never gets here (the service checks that first).
 */
export const idleStepAt = (input: {
  readonly nowMs: number;
  readonly lastUseMs: number;
  readonly minutes: IdleMinutes;
  readonly role: 'engine' | 'llm';
  readonly place: MemoryPlace | null;
  readonly placement: MemoryPlacement | null;
}): IdleStep | undefined => {
  const idleMs = input.nowMs - input.lastUseMs;
  if (input.minutes.out !== null && idleMs >= input.minutes.out * MINUTE_MS) {
    return 'out';
  }
  if (
    input.role === 'engine' &&
    input.place === 'vram' &&
    mayStepToRam(input.placement) &&
    input.minutes.toRam !== null &&
    idleMs >= input.minutes.toRam * MINUTE_MS
  ) {
    return 'to-ram';
  }
  return undefined;
};
