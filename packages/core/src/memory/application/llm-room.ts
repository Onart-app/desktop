import { withinVramCap } from '../domain/room.ts';
import { stepForHelper } from './load-plan.ts';

import type { ActContext } from './acts.ts';
import type { Probe } from './probe.ts';

/**
 * The room the helper's start asks outside the memory's lane (a call that brings the server up): `makeRoomForLlm` steps our `auto`
 * engine parts to RAM for what it lacks, from a fresh reading; `llmWithinVramCap` says whether its VRAM stays within the studio's VRAM
 * ceiling, the VRAM the server it replaces holds not counted against it.
 */
export const makeLlmRoom = (probe: Probe, ctx: ActContext) => ({
  makeRoomForLlm: async (needMb: number): Promise<void> => {
    if (needMb <= 0) {
      return;
    }
    probe.invalidate();
    await probe.read();
    await stepForHelper(ctx, needMb);
    probe.invalidate();
  },
  llmWithinVramCap: async (needMb: number): Promise<boolean> => {
    await probe.read();
    return withinVramCap(ctx.table.snapshot('llm'), needMb);
  },
});
