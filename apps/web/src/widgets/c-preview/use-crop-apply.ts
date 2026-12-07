import { ref } from 'vue';

import { cropAsk } from '../../shared/lib/index.ts';

import type { Ref } from 'vue';
import type { FrameId } from '@onart/contracts';
import type { CropCall } from '../../features/frame-actions/index.ts';
import type { CropState } from '../../shared/lib/index.ts';

/** What applying the crop tool reads and drives. */
interface CropApplyEnv {
  /** The tool is on; it ends once the studio takes the act. */
  on: Ref<boolean>;
  /** The open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** The frame and the picture's place to ask the studio for. */
  state: () => CropState;
  /** Why «Застосувати» is refused now, or null. */
  refused: () => string | null;
  /** The picture is enlarged past its own pixels with no margin and the choice of a redraw is not made yet. */
  mustAsk: () => boolean;
  /** The redraw choice of the visit. */
  redraw: Ref<boolean | undefined>;
  /** Asks the studio for the new frame; whether it took the act. */
  cut: (id: FrameId, call: CropCall) => Promise<boolean>;
}

/**
 * «Застосувати» of the crop tool: the studio is asked for the new frame (`busy` while it answers); the tool ends once the studio takes
 * the act and stays when it refused. Where the picture is enlarged with no margin the bar asks once first (`asking`), and `choose` answers
 * it («Перемалювати моделлю» or «Залишити як є»): the choice is kept for the visit and the act is sent.
 */
export function useCropApply(env: CropApplyEnv) {
  const busy = ref(false);
  const asking = ref(false);

  async function send(): Promise<void> {
    const id = env.frameId();
    if (id === null) {
      return;
    }
    busy.value = true;
    try {
      if (await env.cut(id, { ...cropAsk(env.state()), redraw: env.redraw.value })) {
        env.on.value = false;
      }
    } finally {
      busy.value = false;
    }
  }

  async function apply(): Promise<void> {
    if (!env.on.value || busy.value || env.refused() !== null) {
      return;
    }
    if (env.mustAsk()) {
      asking.value = true;
      return;
    }
    await send();
  }

  return {
    busy,
    asking,
    apply,
    choose: async (choice: boolean): Promise<void> => {
      env.redraw.value = choice;
      asking.value = false;
      await apply();
    },
  };
}
