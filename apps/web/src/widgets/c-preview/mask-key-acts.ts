import { stepBrush } from './area-brush.ts';

import type { AreaTool, MaskKey } from './mask-keys.ts';
import type { Ref } from 'vue';

/** What the area mode's keys reach: the tool and the tip, «Готово» and leaving. */
export interface MaskKeyState {
  tool: Ref<AreaTool>;
  brush: Ref<number>;
  done: () => Promise<void>;
  leave: () => void;
  /** The panel's model repaints an area: the brush's keys (B, E, [ and ]) rest where it does not. */
  paints: () => boolean;
}

/** The keys that work the brush. */
const PAINTING_KEYS: ReadonlySet<MaskKey> = new Set(['brush', 'eraser', 'smaller', 'bigger']);

/** The function that does what a key of the area mode (`maskKeyOf`) asks: B, E and H pick the tool, [ and ] step the tip, the rest are «Готово» and Esc. */
export function maskKeyActs(state: MaskKeyState): (key: MaskKey) => void {
  const acts: Record<MaskKey, () => void> = {
    brush: () => (state.tool.value = 'brush'),
    eraser: () => (state.tool.value = 'eraser'),
    hand: () => (state.tool.value = 'hand'),
    smaller: () => (state.brush.value = stepBrush(state.brush.value, -1)),
    bigger: () => (state.brush.value = stepBrush(state.brush.value, 1)),
    done: () => void state.done(),
    leave: state.leave,
  };
  return (key) => {
    if (state.paints() || !PAINTING_KEYS.has(key)) {
      acts[key]();
    }
  };
}
